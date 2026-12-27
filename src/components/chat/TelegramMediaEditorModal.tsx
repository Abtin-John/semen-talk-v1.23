import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Check,
  Crop,
  Edit3,
  FileText,
  FlipHorizontal,
  FlipVertical,
  Image as ImageIcon,
  Palette,
  RotateCcw,
  RotateCw,
  Send,
  Sliders,
  Smile,
  Sparkles,
  Sun,
  Type,
  Video,
  X,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import type { AttachmentKind } from './ComposerExtras';

interface TelegramMediaEditorModalProps {
  file: File | null;
  kind: AttachmentKind | null;
  onClose: () => void;
  onSend: (fileToUpload: File, options: {
    caption: string;
    sendAsFile: boolean;
    quality: string;
  }) => void;
}

type EditorTab = 'crop' | 'brush' | 'quality' | 'adjust' | null;

const STICKER_PACK = ['😀', '😂', '🔥', '❤️', '👍', '🎉', '😎', '⭐', '🚀', '🐱', '🍕', '💎', '🍀', '🎯', '⚡'];

export const TelegramMediaEditorModal: React.FC<TelegramMediaEditorModalProps> = ({
  file,
  kind,
  onClose,
  onSend,
}) => {
  const { lang } = useLanguage();
  const isFa = lang === 'fa';
  const [activeTab, setActiveTab] = useState<EditorTab>(null);
  const [caption, setCaption] = useState('');
  const [sendAsFile, setSendAsFile] = useState(false);

  const labels = {
    editPhoto: isFa ? 'ویرایش عکس' : 'Edit Photo',
    editVideo: isFa ? 'ویرایش ویدیو' : 'Edit Video',
    sendFile: isFa ? 'ارسال فایل' : 'Send File',
    rotate: isFa ? 'چرخش' : 'Rotate',
    addText: isFa ? 'افزودن متن روی تصویر' : 'Add Text',
    textPlaceholder: isFa ? 'متن خود را وارد کنید...' : 'Type text...',
    confirm: isFa ? 'تایید' : 'Confirm',
    stickers: isFa ? 'استیکرها و ایموجی‌ها:' : 'Stickers & Emojis:',
    stickersLabel: isFa ? 'استیکرها:' : 'Stickers:',
    quality: isFa ? 'کیفیت' : 'Quality',
    brightness: isFa ? 'روشنایی (Brightness)' : 'Brightness',
    contrast: isFa ? 'کنتراست (Contrast)' : 'Contrast',
    saturation: isFa ? 'اشباع رنگ (Saturation)' : 'Saturation',
    sendAsFileLabel: isFa ? 'ارسال به صورت فایل (بدون فشرده‌سازی)' : 'Send as file (uncompressed)',
    fileShort: isFa ? 'فایل' : 'File',
    captionPlaceholder: isFa ? 'افزودن کپشن...' : 'Add a caption...',
    cancel: isFa ? 'انصراف' : 'Cancel',
    send: isFa ? 'ارسال' : 'Send',
  };

  // State
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<'free' | '1:1' | '3:2' | '4:3' | '16:9' | '9:16'>('free');

  const [addedText, setAddedText] = useState('');
  const [textInputOpen, setTextInputOpen] = useState(false);
  const [stickers, setStickers] = useState<{ id: string; emoji: string; x: number; y: number }[]>([]);

  // Quality states with instant toggle on tab
  const [photoQuality, setPhotoQuality] = useState<'SD' | 'HD'>('HD');
  const [videoQualityIdx, setVideoQualityIdx] = useState<number>(1); // 0: Low, 1: Mid, 2: High
  const videoQualities = ['Low', 'Mid', 'High'] as const;

  const handleQualityTabClick = () => {
    if (isImage) {
      setPhotoQuality((prev) => (prev === 'HD' ? 'SD' : 'HD'));
    } else if (isVideo) {
      setVideoQualityIdx((prev) => (prev + 1) % videoQualities.length);
    }
  };

  const currentVideoQualityLabel = videoQualities[videoQualityIdx];

  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [saturation, setSaturation] = useState(0);
  const [warmth, setWarmth] = useState(0);

  if (!file || !kind) return null;

  const isImage = kind === 'photo' || file.type.startsWith('image/');
  const isVideo = kind === 'video' || file.type.startsWith('video/');
  const previewUrl = isImage ? URL.createObjectURL(file) : null;

  const handleAddSticker = (emoji: string) => {
    setStickers((prev) => [
      ...prev,
      { id: `stk-${Date.now()}`, emoji, x: 40 + Math.random() * 20, y: 40 + Math.random() * 20 },
    ]);
  };

  const getFilterCSS = () => {
    const b = 100 + brightness;
    const c = 100 + contrast;
    const s = 100 + saturation;
    return `brightness(${b}%) contrast(${c}%) saturate(${s}%) hue-rotate(${warmth * 0.5}deg)`;
  };

  const getAspectClass = () => {
    switch (aspectRatio) {
      case '1:1':
        return 'aspect-square max-h-[75vh]';
      case '3:2':
        return 'aspect-[3/2] max-h-[70vh]';
      case '4:3':
        return 'aspect-[4/3] max-h-[70vh]';
      case '16:9':
        return 'aspect-[16/9] max-h-[60vh]';
      case '9:16':
        return 'aspect-[9/16] max-h-[80vh]';
      default:
        return 'max-h-[75vh]';
    }
  };

  const processAndSend = async () => {
    const finalQuality = isImage ? photoQuality : currentVideoQualityLabel;
    if (!isImage || !previewUrl) {
      onSend(file, {
        caption,
        sendAsFile,
        quality: finalQuality,
      });
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = previewUrl;
    await new Promise((resolve) => {
      img.onload = resolve;
    });

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onSend(file, { caption, sendAsFile, quality: finalQuality });
      return;
    }

    let srcW = img.naturalWidth;
    let srcH = img.naturalHeight;

    let cropW = srcW;
    let cropH = srcH;
    let cropX = 0;
    let cropY = 0;

    if (aspectRatio === '1:1') {
      const dim = Math.min(srcW, srcH);
      cropW = dim;
      cropH = dim;
      cropX = (srcW - dim) / 2;
      cropY = (srcH - dim) / 2;
    } else if (aspectRatio === '3:2') {
      if (srcW / srcH > 3 / 2) {
        cropH = srcH;
        cropW = srcH * (3 / 2);
        cropX = (srcW - cropW) / 2;
      } else {
        cropW = srcW;
        cropH = srcW * (2 / 3);
        cropY = (srcH - cropH) / 2;
      }
    } else if (aspectRatio === '4:3') {
      if (srcW / srcH > 4 / 3) {
        cropH = srcH;
        cropW = srcH * (4 / 3);
        cropX = (srcW - cropW) / 2;
      } else {
        cropW = srcW;
        cropH = srcW * (3 / 4);
        cropY = (srcH - cropH) / 2;
      }
    } else if (aspectRatio === '16:9') {
      if (srcW / srcH > 16 / 9) {
        cropH = srcH;
        cropW = srcH * (16 / 9);
        cropX = (srcW - cropW) / 2;
      } else {
        cropW = srcW;
        cropH = srcW * (9 / 16);
        cropY = (srcH - cropH) / 2;
      }
    } else if (aspectRatio === '9:16') {
      if (srcW / srcH > 9 / 16) {
        cropH = srcH;
        cropW = srcH * (9 / 16);
        cropX = (srcW - cropW) / 2;
      } else {
        cropW = srcW;
        cropH = srcW * (16 / 9);
        cropY = (srcH - cropH) / 2;
      }
    }

    const isRotated90or270 = rotation === 90 || rotation === 270;
    canvas.width = isRotated90or270 ? cropH : cropW;
    canvas.height = isRotated90or270 ? cropW : cropH;

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
    ctx.filter = getFilterCSS();

    ctx.drawImage(
      img,
      cropX,
      cropY,
      cropW,
      cropH,
      -cropW / 2,
      -cropH / 2,
      cropW,
      cropH
    );
    ctx.restore();

    if (addedText) {
      ctx.font = 'bold 42px sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 14;
      ctx.fillText(addedText, canvas.width / 2, canvas.height / 2);
    }

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          onSend(file, { caption, sendAsFile, quality: finalQuality });
          return;
        }
        const croppedFile = new File([blob], file.name, { type: file.type || 'image/jpeg' });
        onSend(croppedFile, { caption, sendAsFile, quality: finalQuality });
      },
      file.type || 'image/jpeg',
      photoQuality === 'HD' ? 0.92 : 0.75
    );
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-black/98 backdrop-blur-2xl flex flex-col justify-between select-none overflow-hidden"
      >
        {/* Full-Screen Top Header */}
        <div className="absolute top-0 inset-x-0 z-30 flex items-center justify-between px-6 py-4 bg-gradient-to-b from-black/90 via-black/40 to-transparent text-white">
          <h3 className="font-bold text-base tracking-wide">
            {isImage ? labels.editPhoto : isVideo ? labels.editVideo : labels.sendFile}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2.5 rounded-full bg-white/10 hover:bg-white/25 text-white transition-colors cursor-pointer backdrop-blur-md"
            aria-label={labels.cancel}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Center Canvas / Media Preview Area */}
        <div className="flex-1 flex items-center justify-center p-4 relative overflow-hidden">
          <div
            className={`relative transition-all duration-300 flex items-center justify-center overflow-hidden ${getAspectClass()}`}
            style={{
              transform: `rotate(${rotation}deg) scaleX(${flipH ? -1 : 1}) scaleY(${flipV ? -1 : 1})`,
            }}
          >
            {isImage && previewUrl ? (
              <img
                src={previewUrl}
                alt={file.name}
                style={{ filter: getFilterCSS() }}
                className="max-h-[75vh] max-w-full object-contain shadow-2xl transition-all rounded-xl"
              />
            ) : isVideo ? (
              <div
                style={{ filter: getFilterCSS() }}
                className="flex flex-col items-center justify-center text-white p-8 rounded-3xl bg-white/10 border border-white/25 shadow-2xl backdrop-blur-md"
              >
                <Video className="w-16 h-16 text-violet-400 mb-3" />
                <span className="text-sm font-bold truncate max-w-[280px]">{file.name}</span>
                <span className="text-xs text-white/75 font-mono-num mt-1">
                  {labels.quality}: {currentVideoQualityLabel}
                </span>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 text-white">
                <FileText className="w-16 h-16 text-amber-400" />
                <span className="text-sm font-semibold truncate max-w-[280px]">{file.name}</span>
              </div>
            )}

            {/* Added Text Overlay */}
            {addedText && (
              <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-black/80 text-white px-4 py-2 rounded-xl text-lg font-bold shadow-2xl border border-white/30 backdrop-blur-md pointer-events-none">
                {addedText}
              </div>
            )}

            {/* Stickers Overlays */}
            {stickers.map((stk) => (
              <div
                key={stk.id}
                style={{ top: `${stk.y}%`, left: `${stk.x}%` }}
                className="absolute transform -translate-x-1/2 -translate-y-1/2 text-4xl select-none filter drop-shadow-xl pointer-events-none"
              >
                {stk.emoji}
              </div>
            ))}
          </div>
        </div>

        {/* Single Floating Liquid Glass Telegram Bar with Icon-Only Buttons */}
        <div className="absolute bottom-20 inset-x-0 z-30 px-4 flex items-center justify-center pointer-events-auto">
          <div className="backdrop-blur-2xl bg-black/50 border border-white/20 shadow-2xl rounded-full p-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'crop' ? null : 'crop')}
              aria-label="Crop & Rotate"
              title="Crop & Rotate"
              className={`p-3 rounded-full transition-all cursor-pointer shadow-md ${
                activeTab === 'crop'
                  ? 'bg-[#3390ec] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Crop className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'brush' ? null : 'brush')}
              aria-label="Drawing & Text"
              title="Drawing & Text"
              className={`p-3 rounded-full transition-all cursor-pointer shadow-md ${
                activeTab === 'brush'
                  ? 'bg-[#3390ec] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Palette className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={handleQualityTabClick}
              aria-label="Quality"
              title="Toggle Quality"
              className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white font-bold font-mono-num text-xs transition-all cursor-pointer shadow-md flex items-center gap-1.5"
            >
              <Sliders className="w-4 h-4 text-[#3390ec]" />
              <span>{isImage ? photoQuality : currentVideoQualityLabel}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'adjust' ? null : 'adjust')}
              aria-label="Color & Brightness"
              title="Color & Brightness"
              className={`p-3 rounded-full transition-all cursor-pointer shadow-md ${
                activeTab === 'adjust'
                  ? 'bg-[#3390ec] text-white'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              <Sun className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Expanded Panel for Active Tab */}
        <AnimatePresence>
          {activeTab && activeTab !== 'quality' && (
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 30 }}
              className="absolute bottom-36 inset-x-4 max-w-md mx-auto z-40 rounded-3xl backdrop-blur-2xl bg-[#1c2128]/95 border border-white/15 p-4 shadow-2xl text-white text-xs space-y-3"
            >
              {activeTab === 'crop' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white/90">{labels.rotate}</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRotation((r) => (r - 90 + 360) % 360)}
                        className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
                        title="Rotate"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setFlipH((v) => !v)}
                        className={`p-2 rounded-xl bg-white/10 cursor-pointer ${flipH ? 'bg-[#3390ec]' : ''}`}
                        title="Flip H"
                      >
                        <FlipHorizontal className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-6 gap-1">
                    {(['free', '1:1', '3:2', '4:3', '16:9', '9:16'] as const).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setAspectRatio(ratio)}
                        className={`py-2 rounded-xl text-[10px] font-bold uppercase transition-colors cursor-pointer ${
                          aspectRatio === ratio
                            ? 'bg-[#3390ec] text-white'
                            : 'bg-white/10 text-white/70 hover:bg-white/15'
                        }`}
                      >
                        {ratio}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === 'brush' && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setTextInputOpen((v) => !v)}
                      className="px-3 py-2 rounded-xl bg-white/10 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-white/20 cursor-pointer"
                    >
                      <Type className="w-4 h-4" />
                      {labels.addText}
                    </button>
                  </div>

                  {textInputOpen && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        dir="auto"
                        value={addedText}
                        onChange={(e) => setAddedText(e.target.value)}
                        placeholder={labels.textPlaceholder}
                        className="flex-1 px-3 py-2 rounded-xl bg-black/50 border border-white/20 text-xs text-white focus:outline-none focus:border-[#3390ec]"
                      />
                      <button
                        type="button"
                        onClick={() => setTextInputOpen(false)}
                        className="px-4 py-2 rounded-xl bg-[#3390ec] text-white font-bold cursor-pointer"
                      >
                        {labels.confirm}
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    <span className="text-[11px] text-white/70">{labels.stickersLabel}</span>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {STICKER_PACK.map((emo) => (
                        <button
                          key={emo}
                          type="button"
                          onClick={() => handleAddSticker(emo)}
                          className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-lg transition-transform hover:scale-115 cursor-pointer shadow-xs"
                        >
                          {emo}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'adjust' && (
                <div className="space-y-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/70">
                      <span>{labels.brightness}</span>
                      <span className="font-mono-num">{brightness}</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={brightness}
                      onChange={(e) => setBrightness(Number(e.target.value))}
                      className="w-full accent-[#3390ec] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/70">
                      <span>{labels.contrast}</span>
                      <span className="font-mono-num">{contrast}</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={contrast}
                      onChange={(e) => setContrast(Number(e.target.value))}
                      className="w-full accent-[#3390ec] cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/70">
                      <span>{labels.saturation}</span>
                      <span className="font-mono-num">{saturation}</span>
                    </div>
                    <input
                      type="range"
                      min="-50"
                      max="50"
                      value={saturation}
                      onChange={(e) => setSaturation(Number(e.target.value))}
                      className="w-full accent-[#3390ec] cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Full-Screen Bottom Footer (Caption & Send) */}
        <div className="absolute bottom-0 inset-x-0 z-30 px-6 py-4 bg-gradient-to-t from-black/95 via-black/75 to-transparent flex items-center gap-3">
          {(isImage || isVideo) && (
            <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white/10 cursor-pointer hover:bg-white/20 text-xs text-white shrink-0 backdrop-blur-md">
              <span className="font-medium hidden sm:inline">{labels.sendAsFileLabel}</span>
              <span className="font-medium sm:hidden">{labels.fileShort}</span>
              <input
                type="checkbox"
                checked={sendAsFile}
                onChange={(e) => setSendAsFile(e.target.checked)}
                className="w-4 h-4 rounded text-[#3390ec] cursor-pointer"
              />
            </label>
          )}
          <input
            type="text"
            dir="auto"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder={labels.captionPlaceholder}
            className="flex-1 px-4 py-3 rounded-2xl bg-white/10 border border-white/20 text-sm text-white placeholder-white/50 focus:outline-none focus:border-[#3390ec] backdrop-blur-md"
          />
          <button
            type="button"
            onClick={() => void processAndSend()}
            className="px-6 py-3 rounded-2xl bg-[#3390ec] text-white text-xs font-bold inline-flex items-center gap-2 hover:bg-[#2b7bc0] shadow-2xl transition-colors cursor-pointer shrink-0"
          >
            <span>{labels.send}</span>
            <Send className="w-4 h-4" />
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
