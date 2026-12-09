import { useEffect, useRef, useState, useCallback } from 'react';
import { ServerlessSignalingTransport } from '../network/serverlessTransport';
import { isStaticEdgeHost, isJsonResponse } from '../utils/helpers';

export function useSocket() {
  const socketRef = useRef(null);
  const [isConnected, setIsConnected] = useState(false);
  const [socketId, setSocketId] = useState(null);
  const [isServerless, setIsServerless] = useState(false);

  useEffect(() => {
    const preferServerless = isStaticEdgeHost();

    let cancelled = false;
    let client = null;
    let fallbackTimer = null;
    let switchedToServerless = false;
    const healthController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let healthTimeout = null;

    const clearFallbackTimer = () => {
      if (fallbackTimer) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const setupServerlessTransport = () => {
      if (cancelled || switchedToServerless) return;
      switchedToServerless = true;
      clearFallbackTimer();
      console.log('[Signaling] Activating Decentralized Serverless Transport (MQTT over WSS)...');
      if (client && typeof client.disconnect === 'function') {
        try { client.disconnect(); } catch (e) {}
        client = null;
      }

      const serverless = new ServerlessSignalingTransport();
      socketRef.current = serverless;
      setIsServerless(true);
      setSocketId(serverless.id);

      serverless.on('connect', () => {
        if (cancelled) return;
        setIsConnected(true);
        setSocketId(serverless.id);
      });

      serverless.on('disconnect', () => {
        if (cancelled) return;
        setIsConnected(false);
      });

      if (serverless.connected) {
        setIsConnected(true);
      }
    };

    const startSocketIoClient = async () => {
      if (cancelled || switchedToServerless) return;
      try {
        const { io } = await import('socket.io-client');
        if (cancelled || switchedToServerless) return;

        client = io({
          reconnection: true,
          reconnectionAttempts: 3,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 3000,
          timeout: 4000,
          transports: ['websocket', 'polling']
        });

        socketRef.current = client;

        client.on('connect', () => {
          clearFallbackTimer();
          if (cancelled) return;
          setIsConnected(true);
          setSocketId(client.id);
          setIsServerless(false);
        });

        client.on('disconnect', () => {
          if (cancelled) return;
          setIsConnected(false);
        });

        // If cannot connect to local server within 3 seconds, auto-fallback to serverless
        fallbackTimer = setTimeout(() => {
          if (!cancelled && client && !client.connected) {
            console.warn('[Signaling] Local Socket.IO unreachable. Automatically falling back to Serverless Mode...');
            setupServerlessTransport();
          }
        }, 3000);

        client.on('connect_error', () => {
          if (!cancelled && client && !client.connected) {
            console.warn('[Signaling] Socket.IO connection failed. Switching to Serverless Mode...');
            setupServerlessTransport();
          }
        });
      } catch {
        if (!cancelled) setupServerlessTransport();
      }
    };

    if (preferServerless) {
      setupServerlessTransport();
    } else {
      if (healthController) {
        healthTimeout = setTimeout(() => healthController.abort(), 2500);
      }
      fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        ...(healthController ? { signal: healthController.signal } : {})
      })
        .then((res) => {
          if (healthTimeout) {
            clearTimeout(healthTimeout);
            healthTimeout = null;
          }
          if (cancelled) return;
          if (res.ok && isJsonResponse(res)) {
            startSocketIoClient();
          } else {
            setupServerlessTransport();
          }
        })
        .catch(() => {
          if (healthTimeout) {
            clearTimeout(healthTimeout);
            healthTimeout = null;
          }
          if (!cancelled) setupServerlessTransport();
        });
    }

    return () => {
      cancelled = true;
      clearFallbackTimer();
      if (healthTimeout) clearTimeout(healthTimeout);
      if (healthController) {
        try { healthController.abort(); } catch {}
      }
      if (socketRef.current && typeof socketRef.current.disconnect === 'function') {
        socketRef.current.disconnect();
      }
    };
  }, []);

  const emitWithAck = useCallback((event, data) => {
    return new Promise((resolve, reject) => {
      const socket = socketRef.current;
      if (!socket) {
        return reject(new Error('Signaling client is not initialized.'));
      }

      const executeEmit = () => {
        let timeoutId = setTimeout(() => {
          timeoutId = null;
          reject(new Error(`Request timed out for event: ${event}`));
        }, 8000);

        const ackCallback = (response) => {
          if (!timeoutId) return;
          clearTimeout(timeoutId);
          timeoutId = null;
          if (response && response.error) {
            reject(new Error(response.message || response.error));
          } else {
            resolve(response);
          }
        };

        if (data !== undefined) {
          socket.emit(event, data, ackCallback);
        } else {
          socket.emit(event, ackCallback);
        }
      };

      if (socket.connected) {
        executeEmit();
      } else {
        let connectTimeout = setTimeout(() => {
          connectTimeout = null;
          socket.off?.('connect', onConnect);
          reject(new Error('Connection to signaling network timed out. Please check your connection.'));
        }, 8000);

        const onConnect = () => {
          if (!connectTimeout) return;
          clearTimeout(connectTimeout);
          connectTimeout = null;
          executeEmit();
        };

        socket.once?.('connect', onConnect);
      }
    });
  }, []);

  return {
    socket: socketRef.current,
    isConnected,
    socketId,
    isServerless,
    emitWithAck
  };
}
