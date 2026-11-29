import React from 'react';
import { Mic, Video, X, Settings2 } from 'lucide-react';

export default function DeviceSettingsModal({
  isOpen,
  onClose,
  devices,
  selectedAudioDevice,
  selectedVideoDevice,
  onSelectAudioDevice,
  onSelectVideoDevice
}) {
  if (!isOpen) return null;

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && onClose) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-fade-in select-none"
    >
      <div className="bg-white dark:bg-tg-dark-sidebar border border-gray-200 dark:border-gray-800 rounded-2xl shadow-2xl max-w-sm w-full p-4 sm:p-5 text-left max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-gray-200 dark:border-gray-800 mb-4">
          <div className="flex items-center gap-2">
            <div className="p-1.5 bg-tg-blue/10 rounded-xl text-tg-blue">
              <Settings2 className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">Audio & Video Settings</h3>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 rounded-xl active:scale-95 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Microphone Picker */}
        <div className="mb-4">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
            <Mic className="w-3.5 h-3.5 text-tg-blue" />
            <span>Microphone (Audio Input):</span>
          </label>
          <select
            value={selectedAudioDevice}
            onChange={(e) => onSelectAudioDevice(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 dark:bg-tg-dark-panel border border-gray-300 dark:border-gray-700 rounded-xl text-base sm:text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-tg-blue truncate"
          >
            {devices.audioInputs.length === 0 ? (
              <option value="">No microphone found</option>
            ) : (
              devices.audioInputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microphone (${d.deviceId.slice(0, 5)}...)`}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Camera Picker */}
        <div className="mb-5">
          <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1.5">
            <Video className="w-3.5 h-3.5 text-tg-blue" />
            <span>Camera (Video Input):</span>
          </label>
          <select
            value={selectedVideoDevice}
            onChange={(e) => onSelectVideoDevice(e.target.value)}
            className="w-full px-3 py-2 bg-gray-50 dark:bg-tg-dark-panel border border-gray-300 dark:border-gray-700 rounded-xl text-base sm:text-xs text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-tg-blue truncate"
          >
            {devices.videoInputs.length === 0 ? (
              <option value="">No camera found</option>
            ) : (
              devices.videoInputs.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Webcam (${d.deviceId.slice(0, 5)}...)`}
                </option>
              ))
            )}
          </select>
        </div>

        <button
          onClick={onClose}
          className="w-full py-2 bg-tg-blue hover:bg-tg-blue-hover text-white text-xs font-semibold rounded-xl shadow-md transition-all"
        >
          Save & Close
        </button>
      </div>
    </div>
  );
}
