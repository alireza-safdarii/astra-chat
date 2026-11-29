import React from 'react';
import { PhoneCall, ArrowRight } from 'lucide-react';
import { getAvatarGradient, getInitials } from '../utils/helpers';

export default function CallBanner({
  activeCall,
  isInCurrentCall,
  onJoinCall,
  onOpenCallModal
}) {
  if (!activeCall || activeCall.participantCount === 0) return null;

  return (
    <div className="bg-gradient-to-r from-emerald-600 via-teal-600 to-tg-blue text-white px-4 py-2.5 shadow-md flex items-center justify-between z-10 animate-slide-down select-none">
      <div className="flex items-center gap-3">
        {/* Pulsing Green Call Icon */}
        <div className="relative flex items-center justify-center">
          <span className="w-3 h-3 rounded-full bg-emerald-400 absolute animate-ping"></span>
          <div className="w-8 h-8 rounded-full bg-white/20 backdrop-blur-md flex items-center justify-center text-white relative shadow-sm">
            <PhoneCall className="w-4 h-4" />
          </div>
        </div>

        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-xs">Group call in progress</span>
            <span className="text-[11px] bg-white/20 px-2 py-0.5 rounded-full font-medium">
              {activeCall.participantCount} in call
            </span>
          </div>

          {/* Participant initial avatars preview */}
          <div className="flex items-center gap-1 mt-0.5">
            <div className="flex -space-x-1.5 overflow-hidden">
              {activeCall.participants.slice(0, 4).map((p) => {
                const grad = getAvatarGradient(p.username);
                return (
                  <div
                    key={p.socketId}
                    className={`inline-block w-4 h-4 rounded-full bg-gradient-to-tr ${grad} border border-white/60 text-[9px] text-center font-bold leading-4`}
                    title={p.username}
                  >
                    {getInitials(p.username)}
                  </div>
                );
              })}
            </div>
            <span className="text-[10px] text-white/80 ml-1">
              {activeCall.participants.map((p) => p.username).slice(0, 2).join(', ')}
              {activeCall.participantCount > 2 ? ' and others' : ''}
            </span>
          </div>
        </div>
      </div>

      <div>
        {isInCurrentCall ? (
          <button
            onClick={onOpenCallModal}
            className="py-1.5 px-3 bg-white text-emerald-800 hover:bg-white/90 text-xs font-bold rounded-xl shadow-sm transition-all flex items-center gap-1.5"
          >
            <span>Return to Call</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            onClick={onJoinCall}
            className="py-1.5 px-3.5 bg-white text-emerald-800 hover:bg-white/90 text-xs font-bold rounded-xl shadow-sm transition-all flex items-center gap-1.5"
          >
            <span>Join Call</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
