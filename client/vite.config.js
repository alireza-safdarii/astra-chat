import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('/src/components/AdminDashboardModal')) {
            return 'chunk-admin';
          }
          if (norm.includes('/src/components/ChatArea') || norm.includes('/src/components/Sidebar') || norm.includes('/src/components/MessageBubble')) {
            return 'chunk-chat';
          }
          if (
            norm.includes('/src/components/CallModal') ||
            norm.includes('/src/components/InviteManagerModal') ||
            norm.includes('/src/components/OnboardingModal') ||
            norm.includes('/src/components/ChatSettingsModal') ||
            norm.includes('/src/components/CreateRoomModal') ||
            norm.includes('/src/components/RoomMembersModal') ||
            norm.includes('/src/components/JoinRoomKeyModal') ||
            norm.includes('/src/components/DeviceSettingsModal') ||
            norm.includes('/src/components/EmojiPicker') ||
            norm.includes('/src/components/FileTransferModal') ||
            norm.includes('/src/components/ImageLightboxModal')
          ) {
            return 'chunk-modals';
          }
          if (norm.includes('/src/network/serverlessTransport')) {
            return 'chunk-serverless';
          }
          if (norm.includes('/src/hooks/useWebRTC') || norm.includes('/src/hooks/useP2PFileTransfer') || norm.includes('/src/webrtc/')) {
            return 'chunk-webrtc';
          }
          if (!norm.includes('/node_modules/')) return;
          if (norm.includes('/react/') || norm.includes('/react-dom/') || norm.includes('/scheduler/')) {
            return 'vendor-react';
          }
          if (norm.includes('/@noble/')) {
            return 'vendor-crypto';
          }
          if (norm.includes('/socket.io-client/') || norm.includes('/engine.io-client/')) {
            return 'vendor-network';
          }
          if (norm.includes('/lucide-react/')) {
            return 'vendor-icons';
          }
          if (norm.includes('/qrcode/')) {
            return 'vendor-qr';
          }
          return 'vendor-misc';
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://localhost:3001',
        ws: true
      }
    }
  }
});
