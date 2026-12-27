import React, { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { BrandIcon } from './BrandIcon';

const ENTRANCE_DURATION_MS = 1220;
const EXIT_DURATION_MS = 380;

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const SplashScreen: React.FC = () => {
  const { loading: authLoading } = useAuth();
  const [reducedMotion] = useState<boolean>(getPrefersReducedMotion);
  const [entranceComplete, setEntranceComplete] = useState<boolean>(reducedMotion);
  const [isExiting, setIsExiting] = useState<boolean>(false);
  const [isDismissed, setIsDismissed] = useState<boolean>(false);

  useEffect(() => {
    if (isDismissed || entranceComplete) return;
    const timer = window.setTimeout(() => {
      setEntranceComplete(true);
    }, ENTRANCE_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [entranceComplete, isDismissed]);

  const isAppReady = !authLoading;

  useEffect(() => {
    if (isDismissed || isExiting) return;
    if (!entranceComplete || !isAppReady) return;
    setIsExiting(true);
  }, [entranceComplete, isAppReady, isDismissed, isExiting]);

  useEffect(() => {
    if (!isExiting || isDismissed) return;
    const dismissDelay = reducedMotion ? 20 : EXIT_DURATION_MS + 40;
    const timer = window.setTimeout(() => {
      setIsDismissed(true);
    }, dismissDelay);
    return () => window.clearTimeout(timer);
  }, [isDismissed, isExiting, reducedMotion]);

  if (isDismissed) return null;

  return (
    <div
      role="status"
      aria-label="SEMEN APP"
      aria-hidden={isExiting}
      className={`fixed inset-0 z-[9999] min-h-dvh w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] flex items-center justify-center overflow-hidden select-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ps-[env(safe-area-inset-left)] pe-[env(safe-area-inset-right)] transition-opacity duration-[380ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isExiting ? 'opacity-0 pointer-events-none' : 'opacity-100 pointer-events-auto'
      }`}
    >
      <div className="flex flex-col items-center justify-center gap-5 px-6">
        <BrandIcon
          fluid
          size={104}
          className="w-[clamp(80px,22vw,104px)] h-[clamp(80px,22vw,104px)] rounded-[22px] sm:rounded-[26px] shadow-[0_18px_48px_-14px_rgba(123,77,255,0.34)] splash-icon-enter"
        />
        <span
          dir="ltr"
          className="font-display font-bold text-[clamp(1.125rem,3.6vw,1.375rem)] tracking-[0.18em] leading-none text-center text-[var(--text-primary)] splash-wordmark-enter"
        >
          SEMEN APP
        </span>
      </div>
    </div>
  );
};
