import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Shield, RotateCw, CheckCircle2, AlertCircle, ChevronRight, Loader2 } from 'lucide-react';
import { createClientPuzzleChallenge, verifyClientPuzzleSolution } from '../utils/puzzleEngine';
import { getFieldBorderClass } from '../utils/helpers';

export default function PuzzleCaptcha({ isVerified, onVerify, hasError = false }) {
  const [challenge, setChallenge] = useState(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sliderX, setSliderX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState(isVerified ? 'success' : 'idle'); // 'idle' | 'dragging' | 'verifying' | 'success' | 'error'
  const [, setRerender] = useState(0);

  const containerRef = useRef(null);
  const trackRef = useRef(null);
  const sliderXRef = useRef(0);
  const dragStartRef = useRef({ startX: 0, initialSliderX: 0, startTime: 0 });
  const trailRef = useRef([]);

  // Fetch a fresh challenge (tries server API, seamlessly falls back to client-side engine if serverless)
  const fetchChallenge = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg('');
      sliderXRef.current = 0;
      setSliderX(0);
      setStatus('idle');
      trailRef.current = [];

      const isServerless =
        typeof window !== 'undefined' &&
        (window.location.hostname.endsWith('github.io') ||
          window.location.hostname.includes('github') ||
          window.location.protocol === 'file:');

      if (isServerless) {
        const clientChallenge = createClientPuzzleChallenge();
        setChallenge(clientChallenge);
        return;
      }

      try {
        const res = await fetch('/api/puzzle/challenge', { signal: AbortSignal.timeout(2500) });
        if (res.ok) {
          const data = await res.json();
          setChallenge(data);
          return;
        }
      } catch (netErr) {
        // Server unreachable, use in-browser challenge
      }

      const fallbackChallenge = createClientPuzzleChallenge();
      setChallenge(fallbackChallenge);
    } catch (err) {
      console.error('[PuzzleCaptcha] Fetch challenge error:', err);
      setErrorMsg('Failed to load puzzle. Click refresh to retry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVerified) {
      fetchChallenge();
    } else {
      setStatus('success');
    }
  }, [isVerified, fetchChallenge]);

  // Keep track of window resize to re-render scale
  useEffect(() => {
    const handleResize = () => setRerender((v) => v + 1);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Handle pointer down (Mouse & Touch)
  const handlePointerDown = (e) => {
    if (status === 'verifying' || status === 'success' || loading || !challenge) return;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    dragStartRef.current = {
      startX: clientX,
      initialSliderX: sliderXRef.current,
      startTime: Date.now()
    };
    trailRef.current = [{ x: clientX, y: clientY, t: Date.now() }];

    setIsDragging(true);
    setStatus('dragging');
    setErrorMsg('');
  };

  // Handle pointer move
  const handlePointerMove = useCallback((e) => {
    if (!trackRef.current) return;

    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;

    const deltaX = clientX - dragStartRef.current.startX;
    const trackWidth = trackRef.current.clientWidth;
    const handleWidth = 44;
    const maxSliderX = Math.max(1, trackWidth - handleWidth);

    const newSliderX = Math.max(0, Math.min(maxSliderX, dragStartRef.current.initialSliderX + deltaX));
    sliderXRef.current = newSliderX;
    setSliderX(newSliderX);

    if (trailRef.current.length < 50) {
      trailRef.current.push({ x: clientX, y: clientY, t: Date.now() });
    }
  }, []);

  // Handle pointer up (Verify)
  const handlePointerUp = useCallback(async () => {
    setIsDragging(false);

    if (!challenge || !trackRef.current) {
      return;
    }

    setStatus('verifying');

    const durationMs = Date.now() - dragStartRef.current.startTime;
    const trackWidth = trackRef.current.clientWidth;
    const handleWidth = 44;
    const maxSliderX = Math.max(1, trackWidth - handleWidth);

    const currentX = sliderXRef.current;
    const ratio = currentX / maxSliderX;

    // Map ratio to SVG 320 coordinate space
    const minPieceX = 10;
    const maxPieceTravel = challenge.width - challenge.pieceSize - 10;
    const computedUserX = Math.round(minPieceX + ratio * (maxPieceTravel - minPieceX));

    try {
      let data = null;

      if (challenge.isClientGenerated) {
        data = verifyClientPuzzleSolution({
          challengeId: challenge.challengeId,
          userX: computedUserX,
          durationMs,
          trail: trailRef.current
        });
      } else {
        try {
          const res = await fetch('/api/puzzle/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              challengeId: challenge.challengeId,
              userX: computedUserX,
              timestamp: challenge.timestamp,
              signature: challenge.signature,
              trail: trailRef.current,
              durationMs
            })
          });
          data = await res.json();
        } catch (fetchErr) {
          // If server verify failed, fall back to client verify
          data = verifyClientPuzzleSolution({
            challengeId: challenge.challengeId,
            userX: computedUserX,
            durationMs,
            trail: trailRef.current
          });
        }
      }

      if (data && data.success && data.verificationToken) {
        setStatus('success');
        if (data.sessionToken) {
          sessionStorage.setItem('astra_session_token', data.sessionToken);
        }
        onVerify?.(data.verificationToken, data.sessionToken);
      } else {
        setStatus('error');
        setErrorMsg(data.message || 'Position incorrect. Please try again.');
        // Auto reset after 800ms
        setTimeout(() => {
          fetchChallenge();
        }, 900);
      }
    } catch (err) {
      console.error('[PuzzleCaptcha] Verify error:', err);
      setStatus('error');
      setErrorMsg('Network error. Retrying...');
      setTimeout(() => {
        fetchChallenge();
      }, 900);
    }
  }, [challenge, fetchChallenge, onVerify]);

  // Window event listeners for drag
  useEffect(() => {
    if (!isDragging) return;

    const onMove = (e) => {
      e.preventDefault();
      handlePointerMove(e);
    };
    const onUp = () => handlePointerUp();

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onUp);

    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onUp);
    };
  }, [isDragging, handlePointerMove, handlePointerUp]);

  // Pixel-perfect coordinate calculation
  const containerWidth = containerRef.current ? containerRef.current.clientWidth : 320;
  const scale = containerWidth / 320;

  const trackWidth = trackRef.current ? trackRef.current.clientWidth : 320;
  const handleWidth = 44;
  const maxSliderX = Math.max(1, trackWidth - handleWidth);
  const ratio = sliderX / maxSliderX;

  const minPieceX = 10;
  const maxPieceTravel = challenge ? challenge.width - challenge.pieceSize - 10 : 266;
  const pieceSvgX = minPieceX + ratio * (maxPieceTravel - minPieceX);
  const pieceSvgY = challenge ? challenge.targetY : 30;

  const margin = challenge ? challenge.margin : 12;
  const pieceBoxSize = challenge ? challenge.pieceBoxSize : 68;

  // Rendered DOM styles
  const pieceDomLeft = (pieceSvgX - margin) * scale;
  const pieceDomTop = (pieceSvgY - margin) * scale;
  const pieceDomWidth = pieceBoxSize * scale;
  const pieceDomHeight = pieceBoxSize * scale;

  const puzzleBoxHasError = status === 'error' || (hasError && !isVerified);

  return (
    <div
      className={`w-full rounded-2xl border p-3 sm:p-3.5 space-y-3 select-none transition-colors ${getFieldBorderClass(
        puzzleBoxHasError,
        'bg-gray-50 dark:bg-tg-dark-panel/95 border-gray-200 dark:border-gray-700/80'
      )}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between text-xs pb-1 border-b border-gray-200/60 dark:border-gray-700/40">
        <div className="flex items-center gap-1.5 font-bold text-gray-800 dark:text-gray-200">
          <Shield className="w-4 h-4 text-tg-blue" />
          <span>Security Verification</span>
        </div>
        <div className="flex items-center gap-2">
          {status === 'success' ? (
            <span className="text-[11px] font-bold text-emerald-500 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Passed</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={fetchChallenge}
              disabled={loading || status === 'verifying'}
              className="text-gray-400 hover:text-tg-blue p-1 rounded-lg transition-colors disabled:opacity-50"
              title="Refresh puzzle"
            >
              <RotateCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Visual Canvas Area */}
      <div
        ref={containerRef}
        className="relative w-full aspect-[2/1] rounded-xl overflow-hidden bg-gray-950 border border-gray-700/80 shadow-inner select-none flex items-center justify-center"
      >
        {loading && (
          <div className="absolute inset-0 bg-gray-950/85 z-20 flex flex-col items-center justify-center gap-2 text-white">
            <Loader2 className="w-6 h-6 animate-spin text-tg-blue" />
            <span className="text-xs text-gray-300 font-medium">Generating puzzle...</span>
          </div>
        )}

        {/* Background Image with Cutout Slot */}
        {challenge && challenge.bgSvg && (
          <div
            className="w-full h-full pointer-events-none select-none"
            dangerouslySetInnerHTML={{ __html: challenge.bgSvg }}
          />
        )}

        {/* Moving Puzzle Piece */}
        {challenge && challenge.pieceSvg && status !== 'success' && (
          <div
            className="absolute z-10 pointer-events-none select-none"
            style={{
              top: `${pieceDomTop}px`,
              left: `${pieceDomLeft}px`,
              width: `${pieceDomWidth}px`,
              height: `${pieceDomHeight}px`
            }}
          >
            <div
              className="w-full h-full"
              dangerouslySetInnerHTML={{ __html: challenge.pieceSvg }}
            />
          </div>
        )}

        {/* Success Overlay */}
        {status === 'success' && (
          <div className="absolute inset-0 bg-emerald-950/75 backdrop-blur-[2px] z-20 flex flex-col items-center justify-center gap-1 text-white animate-fade-in">
            <div className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/40">
              <CheckCircle2 className="w-6 h-6 text-white stroke-[2.5]" />
            </div>
            <span className="text-xs font-bold text-emerald-300 mt-1">Verification Complete</span>
          </div>
        )}
      </div>

      {/* Instruction or Error */}
      <div className="flex items-center justify-between text-[11px] px-1">
        {status === 'error' ? (
          <span className="text-rose-500 font-semibold flex items-center gap-1 animate-shake">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{errorMsg || 'Alignment incorrect. Try again.'}</span>
          </span>
        ) : status === 'success' ? (
          <span className="text-emerald-500 font-semibold">
            Human verified successfully.
          </span>
        ) : (
          <span className="text-gray-500 dark:text-gray-400 font-medium">
            Drag the slider to fit the puzzle piece
          </span>
        )}
      </div>

      {/* Slider Track */}
      <div
        ref={trackRef}
        className={`relative h-11 w-full rounded-xl border transition-colors select-none touch-none ${
          status === 'success'
            ? 'bg-emerald-500/15 border-emerald-500/40'
            : status === 'error'
            ? 'bg-rose-500/10 border-rose-500/30'
            : 'bg-gray-100 dark:bg-gray-800/90 border-gray-300 dark:border-gray-700'
        }`}
      >
        {/* Filled Track Progress */}
        <div
          className={`absolute left-0 top-0 bottom-0 rounded-xl transition-all ${
            status === 'success'
              ? 'bg-emerald-500/30'
              : status === 'error'
              ? 'bg-rose-500/25'
              : 'bg-tg-blue/20'
          }`}
          style={{ width: `${sliderX + handleWidth / 2}px` }}
        />

        {/* Track Label */}
        {status !== 'success' && status !== 'verifying' && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-xs text-gray-400 dark:text-gray-500 font-medium">
            Slide to complete
          </div>
        )}

        {/* Draggable Thumb Button */}
        <div
          onMouseDown={handlePointerDown}
          onTouchStart={handlePointerDown}
          className={`absolute top-1 bottom-1 w-11 rounded-lg flex items-center justify-center shadow-md cursor-grab active:cursor-grabbing transition-transform ${
            status === 'success'
              ? 'bg-emerald-500 text-white shadow-emerald-500/30 cursor-default'
              : status === 'error'
              ? 'bg-rose-500 text-white shadow-rose-500/30'
              : status === 'verifying'
              ? 'bg-tg-blue text-white shadow-tg-blue/30 cursor-wait'
              : 'bg-gradient-to-r from-tg-blue to-blue-600 hover:from-tg-blue-hover hover:to-blue-700 text-white shadow-tg-blue/25'
          }`}
          style={{
            transform: `translateX(${sliderX}px)`,
            touchAction: 'none'
          }}
        >
          {status === 'verifying' ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : status === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-white stroke-[2.5]" />
          ) : status === 'error' ? (
            <AlertCircle className="w-5 h-5 text-white" />
          ) : (
            <ChevronRight className="w-5 h-5 text-white stroke-[2.5]" />
          )}
        </div>
      </div>
    </div>
  );
}
