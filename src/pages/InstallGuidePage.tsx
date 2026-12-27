import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Info, MonitorSmartphone, Smartphone } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { BrandIcon } from '../components/BrandIcon';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { ThemeLanguageControls } from '../components/ThemeLanguageControls';
import { SEOHead } from '../components/SEOHead';

export const InstallGuidePage: React.FC = () => {
  const { t } = useLanguage();
  const { isInstalled } = usePWAInstall();

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] canvas-ambient text-[var(--text-primary)]">
      <SEOHead
        title="Install SEMEN — Progressive Web App Guide"
        description="Step-by-step instructions to install SEMEN in standalone mode on Android, iPhone, iPad, Windows, macOS, and Linux."
      />

      <header className="sticky top-0 z-20 glass-panel border-t-0 border-x-0">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] min-h-[44px] transition-colors"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span>{t.controls.backHome}</span>
          </Link>
          <ThemeLanguageControls compact />
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6">
        <div className="glass-elevated rounded-3xl p-7 sm:p-9 flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <BrandIcon size={72} className="shadow-lg" />
          <div className="space-y-2 flex-1">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">{t.install.title}</h1>
            <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
              {t.install.subtitle}
            </p>
            <div className="pt-2">
              {isInstalled ? (
                <div className="inline-flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t.install.alreadyInstalled}</span>
                </div>
              ) : (
                <PWAInstallButton />
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="glass-panel rounded-3xl p-6 space-y-3 hover:border-[var(--border-strong)] transition-colors">
            <div className="flex items-center gap-2.5 text-[var(--accent)] font-semibold">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center">
                <MonitorSmartphone className="w-5 h-5" />
              </div>
              <h2 className="font-display text-lg text-[var(--text-primary)]">{t.install.chromiumTitle}</h2>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{t.install.chromiumSteps}</p>
          </section>

          <section className="glass-panel rounded-3xl p-6 space-y-3 hover:border-[var(--border-strong)] transition-colors">
            <div className="flex items-center gap-2.5 text-[var(--accent)] font-semibold">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <h2 className="font-display text-lg text-[var(--text-primary)]">{t.install.iosTitle}</h2>
            </div>
            <ol className="space-y-2 text-sm text-[var(--text-secondary)] leading-relaxed">
              <li>{t.install.iosStep1}</li>
              <li>{t.install.iosStep2}</li>
              <li>{t.install.iosStep3}</li>
            </ol>
          </section>
        </div>

        <section className="glass-panel rounded-2xl p-5 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <Info className="w-4 h-4" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">{t.install.offlineNoteTitle}</h3>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
              {t.install.offlineNoteBody}
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
