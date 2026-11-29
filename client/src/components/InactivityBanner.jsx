import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

export default function InactivityBanner({ remainingSeconds, onStayActive }) {
  if (remainingSeconds === null || remainingSeconds > 300 || remainingSeconds <= 0) {
    return null;
  }

  const mins = Math.floor(remainingSeconds / 60);
  const secs = remainingSeconds % 60;
  const timeFormatted = `${mins}:${secs < 10 ? '0' : ''}${secs}`;

  return (
    <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 z-[100] max-w-md w-auto px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-2xl bg-amber-500/95 dark:bg-amber-600/95 text-white shadow-2xl border border-amber-300/40 backdrop-blur-md flex items-center justify-between gap-2.5 text-xs sm:text-sm animate-fade-in">
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
        <span className="font-medium truncate">
          Session expires in <strong className="font-mono font-bold text-white underline">{timeFormatted}</strong>
        </span>
      </div>
      <button
        type="button"
        onClick={onStayActive}
        className="px-2.5 py-1 bg-white text-amber-700 hover:bg-amber-50 rounded-xl font-bold text-xs shadow-sm transition-all active:scale-95 shrink-0 flex items-center gap-1"
      >
        <RefreshCw className="w-3 h-3" />
        <span>Stay Active</span>
      </button>
    </div>
  );
}
