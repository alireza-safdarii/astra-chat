import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export default function Toast({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div className="fixed top-3 sm:top-5 left-0 right-0 z-50 flex flex-col items-center gap-2 px-3 sm:px-4 pointer-events-none safe-top">
      {toasts.map((toast) => {
        const isSuccess = toast.type === 'success';
        const isError = toast.type === 'error';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto w-full max-w-md flex items-center justify-between p-3 sm:p-3.5 rounded-xl shadow-xl border text-xs sm:text-sm transition-all duration-200 animate-slide-down ${
              isSuccess
                ? 'bg-emerald-900/95 border-emerald-600/50 text-emerald-100 backdrop-blur-md'
                : isError
                ? 'bg-rose-900/95 border-rose-600/50 text-rose-100 backdrop-blur-md'
                : 'bg-tg-dark-panel/95 border-gray-700 text-gray-100 backdrop-blur-md'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {isSuccess && <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-400 shrink-0" />}
              {isError && <AlertCircle className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400 shrink-0" />}
              {!isSuccess && !isError && <Info className="w-4 h-4 sm:w-5 sm:h-5 text-tg-blue shrink-0" />}
              <span className="font-medium leading-relaxed truncate">{toast.message}</span>
            </div>
            <button
              onClick={() => onDismiss(toast.id)}
              className="p-1 hover:bg-white/10 rounded-lg transition-colors ml-2 shrink-0"
              title="Dismiss"
            >
              <X className="w-4 h-4 opacity-70 hover:opacity-100" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
