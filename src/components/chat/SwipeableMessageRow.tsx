import React, { useRef, useState } from 'react';
import { Reply } from 'lucide-react';

interface SwipeableMessageRowProps {
  children: React.ReactNode;
  onReply: () => void;
  onTap?: () => void;
  className?: string;
}

const SWIPE_TRIGGER_PX = -48;
const MAX_DRAG_PX = -72;

export const SwipeableMessageRow: React.FC<SwipeableMessageRowProps> = ({
  children,
  onReply,
  onTap,
  className = '',
}) => {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);

  const startRef = useRef<{ x: number; y: number; active: boolean; triggered: boolean; moved: boolean }>({
    x: 0,
    y: 0,
    active: false,
    triggered: false,
    moved: false,
  });

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (!touch) return;
    startRef.current = { x: touch.clientX, y: touch.clientY, active: true, triggered: false, moved: false };
    setDragging(true);
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!startRef.current.active) return;
    const touch = e.touches[0];
    if (!touch) return;
    const dx = touch.clientX - startRef.current.x;
    const dy = touch.clientY - startRef.current.y;

    if (!startRef.current.moved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        // Vertical scroll: release swipe lock cleanly
        startRef.current.active = false;
        setDragging(false);
        setOffsetX(0);
        return;
      }
      if (Math.abs(dx) > 8) {
        startRef.current.moved = true;
      }
    }

    if (dx < 0) {
      const clamped = Math.max(MAX_DRAG_PX, dx);
      setOffsetX(clamped);
      if (clamped <= SWIPE_TRIGGER_PX && !startRef.current.triggered) {
        startRef.current.triggered = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
      }
    } else {
      setOffsetX(0);
    }
  };

  const handleTouchEnd = () => {
    const wasTriggered = startRef.current.triggered;
    const hadMoved = startRef.current.moved;
    startRef.current.active = false;
    startRef.current.triggered = false;
    setDragging(false);
    setOffsetX(0);
    if (wasTriggered) {
      onReply();
    } else if (!hadMoved && onTap) {
      // Touch tap handled cleanly by onClick
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
    startRef.current = { x: e.clientX, y: e.clientY, active: true, triggered: false, moved: false };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch' || !startRef.current.active) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (!startRef.current.moved && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4 && dx < 0) {
      startRef.current.moved = true;
      setDragging(true);
    }
    if (startRef.current.moved) {
      const clamped = Math.max(MAX_DRAG_PX, Math.min(0, dx));
      setOffsetX(clamped);
      if (clamped <= SWIPE_TRIGGER_PX && !startRef.current.triggered) {
        startRef.current.triggered = true;
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const wasTriggered = startRef.current.triggered;
    startRef.current.active = false;
    startRef.current.triggered = false;
    setDragging(false);
    setOffsetX(0);
    if (wasTriggered) {
      onReply();
    }
  };

  const progress = Math.min(1, Math.abs(offsetX) / Math.abs(SWIPE_TRIGGER_PX));

  return (
    <div
      className={`relative select-text ${className}`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClick={(e) => {
        if (startRef.current.moved) {
          startRef.current.moved = false;
          return;
        }
        e.stopPropagation();
        onTap?.();
      }}
    >
      {/* Reply indicator revealed on the trailing right edge when swiping left */}
      {offsetX < -4 && (
        <div
          aria-hidden="true"
          style={{
            opacity: progress,
            transform: `translateY(-50%) scale(${0.7 + progress * 0.35})`,
          }}
          className={`pointer-events-none absolute top-1/2 right-1.5 w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
            progress >= 1
              ? 'bg-[var(--accent)] text-white shadow-md'
              : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border border-[var(--border-hairline)]'
          }`}
        >
          <Reply className="w-4 h-4" />
        </div>
      )}

      <div
        style={{
          transform: offsetX !== 0 ? `translateX(${offsetX}px)` : undefined,
        }}
        className={dragging ? '' : 'transition-transform duration-200 ease-out'}
      >
        {children}
      </div>
    </div>
  );
};
