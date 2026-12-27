import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  JALALI_MONTHS_EN,
  JALALI_MONTHS_FA,
  JALALI_WEEKDAYS_SHORT_EN,
  JALALI_WEEKDAYS_SHORT_FA,
  formatShamsiDate,
  getIranianDayInfo,
  getTodayIsoLocal,
  isoDateToJalali,
  jalaliDayOfWeek,
  jalaliMonthLength,
  jalaliToIsoDate,
  toPersianDigits,
} from '../../lib/jalali';

interface ShamsiDatePickerProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  lang: 'en' | 'fa';
  label?: string;
  compact?: boolean;
}

export const ShamsiDatePicker: React.FC<ShamsiDatePickerProps> = ({
  value,
  onChange,
  lang,
  label,
  compact = false,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const todayIso = getTodayIsoLocal();
  const initialJalali = isoDateToJalali(value) ?? isoDateToJalali(todayIso) ?? { jy: 1405, jm: 1, jd: 1 };

  const [viewYear, setViewYear] = useState(initialJalali.jy);
  const [viewMonth, setViewMonth] = useState(initialJalali.jm);

  useEffect(() => {
    const parsed = isoDateToJalali(value);
    if (parsed) {
      setViewYear(parsed.jy);
      setViewMonth(parsed.jm);
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const monthNames = lang === 'fa' ? JALALI_MONTHS_FA : JALALI_MONTHS_EN;
  const weekdayShort = lang === 'fa' ? JALALI_WEEKDAYS_SHORT_FA : JALALI_WEEKDAYS_SHORT_EN;

  const daysGrid = useMemo(() => {
    const firstWeekday = jalaliDayOfWeek(viewYear, viewMonth, 1);
    const total = jalaliMonthLength(viewYear, viewMonth);
    const cells: Array<{ jd: number; iso: string } | null> = [];
    for (let i = 0; i < firstWeekday; i++) cells.push(null);
    for (let d = 1; d <= total; d++) {
      cells.push({
        jd: d,
        iso: jalaliToIsoDate(viewYear, viewMonth, d),
      });
    }
    return cells;
  }, [viewMonth, viewYear]);

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const displayLabel = formatShamsiDate(value, lang, { withWeekday: lang === 'fa' });
  const numericDisplay = formatShamsiDate(value, lang, { numericOnly: true });

  return (
    <div ref={rootRef} className="relative">
      {label && (
        <span className="text-[11px] font-medium text-[var(--text-muted)] block px-1 mb-1">
          {label}
        </span>
      )}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full ${compact ? 'min-h-[38px] px-3 text-xs' : 'min-h-[44px] px-3.5 text-sm'} rounded-xl app-input flex items-center justify-between gap-2 text-start cursor-pointer`}
      >
        <span className="inline-flex items-center gap-2 min-w-0">
          <Calendar className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="truncate font-medium">{displayLabel}</span>
        </span>
        <span className="text-[11px] text-[var(--text-muted)] font-mono-num shrink-0" dir="ltr">
          {numericDisplay}
        </span>
      </button>

      {open && (
        <div className="absolute z-40 mt-2 start-0 w-full min-w-[280px] max-w-[330px] rounded-2xl bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] shadow-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
            >
              <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
            </button>
            <div className="flex items-center gap-1.5 text-sm font-bold">
              <span>{monthNames[viewMonth - 1]}</span>
              <span className="font-mono-num text-[var(--accent)]">
                {lang === 'fa' ? toPersianDigits(viewYear) : viewYear}
              </span>
            </div>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-[var(--bg-subtle)] cursor-pointer transition-colors"
            >
              <ChevronRight className="w-4 h-4 rtl:rotate-180" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-[var(--text-muted)]">
            {weekdayShort.map((w, idx) => (
              <div key={idx} className={`py-1 ${idx === 6 ? 'text-rose-500 font-bold' : ''}`}>
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1 text-xs">
            {daysGrid.map((cell, idx) => {
              if (!cell) return <div key={`blank-${idx}`} />;
              const selected = cell.iso === value;
              const isToday = cell.iso === todayIso;
              const dayInfo = getIranianDayInfo(viewYear, viewMonth, cell.jd);
              const occTitle =
                lang === 'fa' ? dayInfo.occasionsFa.join(' · ') : dayInfo.occasionsEn.join(' · ');
              return (
                <button
                  key={cell.iso}
                  type="button"
                  title={occTitle || undefined}
                  onClick={() => {
                    onChange(cell.iso);
                    setOpen(false);
                  }}
                  className={`relative min-h-[36px] rounded-xl font-mono-num font-semibold flex items-center justify-center transition-colors cursor-pointer ${
                    selected
                      ? 'bg-[var(--accent)] text-white shadow-xs'
                      : isToday
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/40'
                      : dayInfo.isHoliday
                      ? 'text-rose-500 hover:bg-rose-500/10'
                      : 'hover:bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  }`}
                >
                  <span>{lang === 'fa' ? toPersianDigits(cell.jd) : cell.jd}</span>
                  {dayInfo.isOfficialHoliday && !selected && (
                    <span className="absolute bottom-1 w-1 h-1 rounded-full bg-rose-500" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onChange(todayIso);
                setOpen(false);
              }}
              className="text-xs font-semibold text-[var(--accent)] hover:underline px-2 py-1 cursor-pointer"
            >
              {lang === 'fa' ? 'امروز' : 'Today'}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-2 py-1 cursor-pointer"
            >
              {lang === 'fa' ? 'بستن' : 'Close'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
