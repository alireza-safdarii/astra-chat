import React, { useState } from 'react';
import { Smile, Heart, ThumbsUp, Sparkles, Flag } from 'lucide-react';

const EMOJI_CATEGORIES = [
  {
    id: 'smileys',
    name: 'Smileys & Emotion',
    icon: Smile,
    emojis: [
      '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂', '🙃',
      '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗', '😋', '😛',
      '😜', '🤪', '😝', '🤑', '🤗', '🤭', '🤫', '🤔', '🤐', '🤨',
      '😐', '😑', '😶', '😏', '😒', '🙄', '😬', '😮‍💨', '🤥', '😌',
      '😔', '😪', '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧',
      '🥵', '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓',
      '🧐', '😕', '😟', '🙁', '😮', '😯', '😲', '🥺', '😦', '😧',
      '😨', '😰', '😥', '😢', '😭', '😱', '😖', '😣', '😞', '😓'
    ]
  },
  {
    id: 'gestures',
    name: 'Hands & People',
    icon: ThumbsUp,
    emojis: [
      '👍', '👎', '👌', '🤌', '🤏', '✌️', '🤞', '🫰', '🤟', '🤘',
      '🤙', '👈', '👉', '👆', '🖕', '👇', '☝️', '✋', '🤚', '🖐️',
      '🖖', '👋', '🤙', '🤝', '👏', '🙌', '👐', '🤲', '🙏', '✍️',
      '💪', '🦾', '🦿', '🦵', '🦶', '👂', '👃', '🧠', '👀', '👁️'
    ]
  },
  {
    id: 'hearts',
    name: 'Hearts & Symbols',
    icon: Heart,
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔',
      '❤️‍🔥', '❤️‍🩹', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝',
      '💟', '💌', '💋', '💯', '💢', '💥', '💫', '💨', '🔥', '✨'
    ]
  },
  {
    id: 'objects',
    name: 'Objects & Technology',
    icon: Sparkles,
    emojis: [
      '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '🚀', '🛸', '⭐', '🌟',
      '🔒', '🔓', '🔑', '🛡️', '⚔️', '💡', '🔔', '📢', '💬', '💭',
      '📱', '💻', '🖥️', '📡', '🔋', '🔌', '☕', '🍕', '🍰', '🍿'
    ]
  },
  {
    id: 'flags',
    name: 'Flags',
    icon: Flag,
    emojis: [
      '🇺🇸', '🇬🇧', '🇨🇦', '🇦🇺', '🇩🇪', '🇫🇷', '🇮🇹', '🇪🇸', '🇳🇱', '🇨🇭',
      '🇯🇵', '🇰🇷', '🇨🇳', '🇮🇷', '🇹🇷', '🇧🇷', '🇦🇷', '🇸🇪', '🇦🇪', '🇮🇳'
    ]
  }
];

export default function EmojiPicker({ onSelectEmoji, isOpen, onClose }) {
  const [activeCategory, setActiveCategory] = useState('smileys');

  if (!isOpen) return null;

  const currentCat = EMOJI_CATEGORIES.find(c => c.id === activeCategory) || EMOJI_CATEGORIES[0];

  return (
    <>
      {/* Backdrop to close on click outside (especially useful on mobile) */}
      <div className="fixed inset-0 z-30" onClick={onClose} />

      <div className="fixed sm:absolute bottom-16 left-3 right-3 sm:right-auto sm:left-4 z-40 bg-white dark:bg-tg-dark-panel border border-gray-200 dark:border-gray-700 rounded-2xl shadow-2xl w-auto sm:w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden animate-fade-in flex flex-col">
        {/* Category Tabs */}
        <div className="flex items-center justify-around bg-gray-50 dark:bg-tg-dark-sidebar border-b border-gray-200 dark:border-gray-800 p-1.5">
          {EMOJI_CATEGORIES.map(category => {
            const Icon = category.icon;
            const isActive = activeCategory === category.id;
            return (
              <button
                key={category.id}
                onClick={() => setActiveCategory(category.id)}
                className={`p-2 rounded-xl transition-all active:scale-95 ${
                  isActive
                    ? 'bg-tg-blue text-white shadow-sm'
                    : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 hover:bg-gray-200/50 dark:hover:bg-gray-700/50'
                }`}
                title={category.name}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}
        </div>

        {/* Emoji Grid */}
        <div className="p-2.5 sm:p-3 max-h-60 sm:max-h-64 overflow-y-auto grid grid-cols-7 sm:grid-cols-7 gap-1.5 sm:gap-1 scrollbar-thin">
          {currentCat.emojis.map((emoji, idx) => (
            <button
              key={idx}
              onClick={() => onSelectEmoji(emoji)}
              className="w-10 h-10 sm:w-9 sm:h-9 flex items-center justify-center text-xl sm:text-lg rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700/60 active:scale-125 transition-transform"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
