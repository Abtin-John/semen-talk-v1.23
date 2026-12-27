import React, { useMemo, useState } from 'react';
import { EMOJI_TOKEN_REGEX, getAppleEmojiAssetCandidates } from '../../lib/telegramChat';

interface AppleEmojiProps {
  emoji: string;
  sizeClass?: string;
  fallbackTextClass?: string;
  eager?: boolean;
  className?: string;
  alt?: string;
}

export const AppleEmoji: React.FC<AppleEmojiProps> = ({
  emoji,
  sizeClass = 'w-[1.22em] h-[1.22em]',
  fallbackTextClass = '',
  eager = false,
  className = '',
  alt,
}) => {
  const candidates = useMemo(() => getAppleEmojiAssetCandidates(emoji), [emoji]);
  const [attempt, setAttempt] = useState(0);

  React.useEffect(() => {
    setAttempt(0);
  }, [emoji]);

  const src = candidates[attempt];

  if (!src) {
    return (
      <span className={`emoji-ios inline-flex items-center justify-center leading-none select-none ${fallbackTextClass} ${className}`}>
        {emoji}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt ?? emoji}
      draggable={false}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setAttempt((prev) => prev + 1)}
      className={`inline-block align-[-0.2em] object-contain select-none pointer-events-none ${sizeClass} ${className}`}
    />
  );
};

interface AppleEmojiTextProps {
  text: string;
  isIncomingNew?: boolean;
  emojiSizeClass?: string;
}

export const AppleEmojiText: React.FC<AppleEmojiTextProps> = ({
  text,
  isIncomingNew = false,
  emojiSizeClass = 'w-[1.22em] h-[1.22em]',
}) => {
  if (!text) return null;

  const parts = text.split(EMOJI_TOKEN_REGEX);
  if (parts.length <= 1) return <>{text}</>;

  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (idx % 2 === 1) {
          return (
            <AppleEmoji
              key={idx}
              emoji={part}
              sizeClass={emojiSizeClass}
              className={`mx-[0.03em] ${isIncomingNew ? 'emoji-incoming-motion' : ''}`}
            />
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
};
