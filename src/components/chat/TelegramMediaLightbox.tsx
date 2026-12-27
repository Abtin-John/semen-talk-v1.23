import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Download, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';

interface TelegramMediaLightboxProps {
  url: string | null;
  mediaType?: 'photo' | 'video' | 'file';
  fileName?: string;
  fileSize?: number;
  isCachedLocally?: boolean;
  retentionLabel?: string | null;
  onDownloadClick?: () => void;
  onClose: () => void;
}

export const TelegramMediaLightbox: React.FC<TelegramMediaLightboxProps> = ({
  url,
  mediaType = 'photo',
  fileName,
  fileSize,
  isCachedLocally = false,
  retentionLabel = null,
  onDownloadClick,
  onClose,
}) => {
  const { t } = useLanguage();
  const [isZoomed, setIsZoomed] = useState(false);

  if (!url) return null;

  const isLocalBlob = url.startsWith('blob:') || url.startsWith('data:');

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 bg-black/95 backdrop-blur-2xl flex flex-col justify-between select-none overflow-hidden"
      >
        {/* Top Header */}
        <div className="absolute top-0 inset-x-0 z-20 flex items-center justify-between px-4 py-3 bg-gradient-to-b from-black/80 to-transparent text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">
                {fileName || (mediaType === 'video' ? 'Video' : 'Photo')}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/65 font-mono-num">
                {fileSize ? <span>{(fileSize / (1024 * 1024)).toFixed(2)} MB</span> : null}
                {isCachedLocally ? (
                  <span className="text-emerald-300 font-sans">· {t.chats.mediaSavedOnDevice}</span>
                ) : retentionLabel ? (
                  <span className="text-amber-200 font-sans">· {retentionLabel}</span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={url}
              download={fileName || 'media'}
              target={isLocalBlob ? undefined : '_blank'}
              rel={isLocalBlob ? undefined : 'noopener noreferrer'}
              onClick={() => onDownloadClick?.()}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/25 text-white transition-colors cursor-pointer"
              title="Download"
            >
              <Download className="w-5 h-5" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/25 text-white transition-colors cursor-pointer"
              aria-label={t.common.close}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Center Media Area with Swipe-to-Close Drag */}
        <motion.div
          drag="y"
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={0.8}
          onDragEnd={(e, info) => {
            if (Math.abs(info.offset.y) > 120 || Math.abs(info.velocity.y) > 400) {
              onClose();
            }
          }}
          className="flex-1 flex items-center justify-center p-4 relative cursor-grab active:cursor-grabbing"
        >
          {mediaType === 'video' ? (
            <motion.video
              src={url}
              controls
              autoPlay
              playsInline
              className="max-w-full max-h-[85vh] rounded-2xl shadow-2xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <motion.div
              animate={{ scale: isZoomed ? 1.7 : 1 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              onClick={() => setIsZoomed((v) => !v)}
              className="relative max-w-full max-h-[85vh] flex items-center justify-center cursor-zoom-in"
            >
              <img
                src={url}
                alt={fileName || 'Lightbox media'}
                className="max-w-full max-h-[85vh] object-contain rounded-xl shadow-2xl pointer-events-none"
              />
            </motion.div>
          )}
        </motion.div>

        {/* Bottom Bar Hints */}
        <div className="absolute bottom-0 inset-x-0 pb-6 pt-12 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-center text-center text-xs text-white/70 pointer-events-none">
          <span>Swipe down or press ESC to close</span>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
