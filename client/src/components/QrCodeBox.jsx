import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download, QrCode, ShieldCheck } from 'lucide-react';

/**
 * Local client-side QR Code renderer (zero external API calls so secret #key fragments never leak).
 */
export default function QrCodeBox({ url, label = 'Scan QR Code to Join Room', size = 168 }) {
  const canvasRef = useRef(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!url || !canvasRef.current) return;
    setError(false);
    QRCode.toCanvas(
      canvasRef.current,
      url,
      {
        width: size,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: {
          dark: '#0f172a',
          light: '#ffffff'
        }
      },
      (err) => {
        if (err) {
          console.warn('[QrCodeBox] Failed rendering QR:', err);
          setError(true);
        }
      }
    );
  }, [url, size]);

  if (!url) return null;

  const handleSavePng = () => {
    if (!canvasRef.current) return;
    const pngUrl = canvasRef.current.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = `astra-invite-qr-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="p-3.5 bg-white dark:bg-tg-dark-sidebar rounded-2xl border border-gray-200 dark:border-gray-700/80 flex flex-col items-center gap-2.5 text-center shadow-sm animate-fade-in">
      <div className="flex items-center justify-between w-full text-[11px] font-bold text-gray-700 dark:text-gray-200">
        <span className="flex items-center gap-1.5">
          <QrCode className="w-3.5 h-3.5 text-tg-blue" />
          <span>{label}</span>
        </span>
        <span className="inline-flex items-center gap-1 text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
          <ShieldCheck className="w-3 h-3" />
          <span>Offline Local</span>
        </span>
      </div>

      {error ? (
        <div className="text-xs text-rose-500 py-4">Could not render QR code for this URL length.</div>
      ) : (
        <div className="p-2 bg-white rounded-2xl border border-gray-200 shadow-inner">
          <canvas ref={canvasRef} className="block rounded-lg" />
        </div>
      )}

      <div className="flex items-center justify-between w-full gap-2 pt-0.5">
        <span className="text-[10px] text-gray-400 text-left">
          Key stays locally in your browser & QR (#fragment).
        </span>
        {!error && (
          <button
            type="button"
            onClick={handleSavePng}
            className="px-2.5 py-1 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 text-[11px] font-bold flex items-center gap-1 transition-all active:scale-95 shrink-0"
          >
            <Download className="w-3 h-3" />
            <span>Save PNG</span>
          </button>
        )}
      </div>
    </div>
  );
}
