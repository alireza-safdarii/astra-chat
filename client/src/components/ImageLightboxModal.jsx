import React, { useEffect } from 'react';
import { X, Download, ShieldCheck, ZoomIn } from 'lucide-react';
import { isSafeImageDataUrl } from '../utils/imageHelper';

export default function ImageLightboxModal({ image, onClose }) {
  useEffect(() => {
    if (!image) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [image, onClose]);

  if (!image || !isSafeImageDataUrl(image.dataUrl)) return null;

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = image.dataUrl;
    a.download = image.name || `astra-image-${Date.now()}.webp`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex flex-col items-center justify-center p-3 sm:p-6 animate-fade-in select-none"
    >
      {/* Top Toolbar */}
      <div className="w-full max-w-5xl flex items-center justify-between text-white mb-3 px-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>E2EE Image</span>
          </span>
          <span className="text-xs sm:text-sm font-medium text-gray-200 truncate">
            {image.name || 'Encrypted Photo'}
            {image.width && image.height ? ` (${image.width}×${image.height})` : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownload}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-95"
            title="Save decrypted image"
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">Save</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-rose-500/80 text-white transition-all active:scale-95"
            title="Close (Esc)"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Centered Image Canvas */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative max-w-5xl max-h-[82dvh] flex items-center justify-center rounded-2xl overflow-hidden shadow-2xl border border-white/10 bg-black/40"
      >
        <img
          src={image.dataUrl}
          alt={image.name || 'Encrypted image preview'}
          className="max-w-full max-h-[82dvh] object-contain"
        />
      </div>

      <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-gray-400">
        <ZoomIn className="w-3.5 h-3.5" />
        <span>Decrypted strictly in browser RAM • Click outside or press Esc to close</span>
      </div>
    </div>
  );
}
