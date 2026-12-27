export interface JalaliDate {
  jy: number;
  jm: number;
  jd: number;
}

export interface GregorianDate {
  gy: number;
  gm: number;
  gd: number;
}

export const JALALI_MONTHS_FA = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;

export const JALALI_MONTHS_EN = [
  'Farvardin',
  'Ordibehesht',
  'Khordad',
  'Tir',
  'Mordad',
  'Shahrivar',
  'Mehr',
  'Aban',
  'Azar',
  'Dey',
  'Bahman',
  'Esfand',
] as const;

export const JALALI_WEEKDAYS_SHORT_FA = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;
export const JALALI_WEEKDAYS_FULL_FA = [
  'شنبه',
  'یکشنبه',
  'دوشنبه',
  'سه‌شنبه',
  'چهارشنبه',
  'پنجشنبه',
  'جمعه',
] as const;

export const JALALI_WEEKDAYS_SHORT_EN = ['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr'] as const;

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

/**
 * Converts Gregorian (gy, gm: 1..12, gd: 1..31) to Persian Jalali / Shamsi (jy, jm: 1..12, jd: 1..31).
 * Uses the standard jalaali-js 33-year break algorithm (Kazimierz M. Borkowski).
 */
export function gregorianToJalali(gyInput: number, gmInput: number, gdInput: number): JalaliDate {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gmInput > 2 ? gyInput + 1 : gyInput;
  let days =
    355666 +
    365 * gyInput +
    Math.floor((gy2 + 3) / 4) -
    Math.floor((gy2 + 99) / 100) +
    Math.floor((gy2 + 399) / 400) +
    gdInput +
    g_d_m[gmInput - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  const jm = days < 186 ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + (days < 186 ? days % 31 : (days - 186) % 30);
  return { jy, jm, jd };
}

/**
 * Converts Persian Jalali / Shamsi (jy, jm: 1..12, jd: 1..31) to Gregorian (gy, gm: 1..12, gd: 1..31).
 */
export function jalaliToGregorian(jyInput: number, jmInput: number, jdInput: number): GregorianDate {
  const jy = jyInput + 1595;
  let days =
    -355668 +
    365 * jy +
    Math.floor(jy / 33) * 8 +
    Math.floor(((jy % 33) + 3) / 4) +
    jdInput +
    (jmInput < 7 ? (jmInput - 1) * 31 : (jmInput - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const isGregLeap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const sal_a = [0, 31, isGregLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 1;
  while (gm <= 12 && gd > sal_a[gm]) {
    gd -= sal_a[gm];
    gm++;
  }
  return { gy, gm, gd };
}

export function isJalaliLeapYear(jy: number): boolean {
  const mod = jy % 33;
  const normalized = mod < 0 ? mod + 33 : mod;
  return [1, 5, 9, 13, 17, 22, 26, 30].includes(normalized);
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function isoDateToJalali(isoDate: string | null | undefined): JalaliDate | null {
  if (!isoDate) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return null;
  const gy = Number(match[1]);
  const gm = Number(match[2]);
  const gd = Number(match[3]);
  if (!Number.isFinite(gy) || !Number.isFinite(gm) || !Number.isFinite(gd)) return null;
  return gregorianToJalali(gy, gm, gd);
}

export function jalaliToIsoDate(jy: number, jm: number, jd: number): string {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

/**
 * Returns day of week index starting at Saturday = 0 .. Friday = 6.
 */
export function jalaliDayOfWeek(jy: number, jm: number, jd: number): number {
  const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
  const d = new Date(gy, gm - 1, gd);
  return (d.getDay() + 1) % 7;
}

export function formatShamsiDate(
  isoDate: string | null | undefined,
  lang: 'en' | 'fa',
  options?: { withWeekday?: boolean; numericOnly?: boolean },
): string {
  const j = isoDateToJalali(isoDate);
  if (!j) return isoDate ?? '';
  if (options?.numericOnly) {
    const raw = `${j.jy}/${String(j.jm).padStart(2, '0')}/${String(j.jd).padStart(2, '0')}`;
    return lang === 'fa' ? toPersianDigits(raw) : raw;
  }
  const monthName =
    lang === 'fa' ? JALALI_MONTHS_FA[j.jm - 1] : JALALI_MONTHS_EN[j.jm - 1];
  const weekday = options?.withWeekday
    ? `${JALALI_WEEKDAYS_FULL_FA[jalaliDayOfWeek(j.jy, j.jm, j.jd)]} `
    : '';
  if (lang === 'fa') {
    return `${weekday}${toPersianDigits(j.jd)} ${monthName} ${toPersianDigits(j.jy)}`;
  }
  return `${j.jd} ${monthName} ${j.jy}`;
}

export function getTodayIsoLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface IranianDayInfo {
  jy: number;
  jm: number;
  jd: number;
  isFriday: boolean;
  isOfficialHoliday: boolean;
  isHoliday: boolean;
  occasionsFa: string[];
  occasionsEn: string[];
}

interface HolidayOccasion {
  fa: string;
  en: string;
}

const FIXED_SHAMSI_HOLIDAYS: Record<string, HolidayOccasion> = {
  '1-1': { fa: 'جشن نوروز', en: 'Nowruz (Persian New Year)' },
  '1-2': { fa: 'عید نوروز', en: 'Nowruz Holiday' },
  '1-3': { fa: 'عید نوروز', en: 'Nowruz Holiday' },
  '1-4': { fa: 'عید نوروز', en: 'Nowruz Holiday' },
  '1-12': { fa: 'روز جمهوری اسلامی ایران', en: 'Islamic Republic Day' },
  '1-13': { fa: 'روز طبیعت (سیزده‌به‌در)', en: 'Nature Day (Sizdah Be-dar)' },
  '3-14': { fa: 'رحلت حضرت امام خمینی (ره)', en: 'Demise of Imam Khomeini' },
  '3-15': { fa: 'قیام خونین ۱۵ خرداد', en: '15 Khordad Uprising' },
  '11-22': { fa: 'پیروزی انقلاب اسلامی', en: 'Islamic Revolution Victory Day' },
  '12-29': { fa: 'روز ملی شدن صنعت نفت ایران', en: 'Nationalization of Oil Industry Day' },
};

// Verified official Iranian calendar holidays (Institute of Geophysics, University of Tehran) for 1404–1406 SH
const IRAN_VERIFIED_LUNAR_HOLIDAYS: Record<number, Record<string, HolidayOccasion[]>> = {
  1404: {
    '1-2': [{ fa: 'شهادت حضرت امام علی (ع)', en: 'Martyrdom of Imam Ali (AS)' }],
    '1-11': [{ fa: 'عید سعید فطر', en: 'Eid al-Fitr' }],
    '1-12': [{ fa: 'تعطیل به مناسبت عید سعید فطر', en: 'Eid al-Fitr Holiday' }],
    '2-4': [{ fa: 'شهادت امام جعفر صادق (ع)', en: 'Martyrdom of Imam Sadiq (AS)' }],
    '3-16': [{ fa: 'عید سعید قربان', en: 'Eid al-Adha' }],
    '3-24': [{ fa: 'عید سعید غدیر خم', en: 'Eid al-Ghadir' }],
    '4-14': [{ fa: 'تاسوعای حسینی', en: 'Tasu’a' }],
    '4-15': [{ fa: 'عاشورای حسینی', en: 'Ashura' }],
    '5-23': [{ fa: 'اربعین حسینی', en: 'Arbaeen' }],
    '5-31': [{ fa: 'رحلت رسول اکرم (ص) و شهادت امام حسن مجتبی (ع)', en: 'Demise of Prophet Muhammad (PBUH)' }],
    '6-2': [{ fa: 'شهادت امام رضا (ع)', en: 'Martyrdom of Imam Reza (AS)' }],
    '6-10': [{ fa: 'شهادت امام حسن عسکری (ع)', en: 'Martyrdom of Imam Askari (AS)' }],
    '6-19': [{ fa: 'ولادت رسول اکرم (ص) و امام جعفر صادق (ع)', en: 'Birth of Prophet Muhammad (PBUH)' }],
    '9-3': [{ fa: 'شهادت حضرت فاطمه زهرا (س)', en: 'Martyrdom of Lady Fatimah (SA)' }],
    '10-13': [{ fa: 'ولادت امام علی (ع) و روز پدر', en: 'Birth of Imam Ali (AS) / Father’s Day' }],
    '10-27': [{ fa: 'مبعث حضرت رسول اکرم (ص)', en: 'Mab’ath' }],
    '11-15': [{ fa: 'ولادت حضرت قائم (عج) و نیمه شعبان', en: 'Mid-Sha’ban' }],
  },
  1405: {
    '1-1': [{ fa: 'عید سعید فطر', en: 'Eid al-Fitr' }],
    '1-2': [{ fa: 'تعطیل به مناسبت عید سعید فطر', en: 'Eid al-Fitr Holiday' }],
    '1-25': [{ fa: 'شهادت امام جعفر صادق (ع)', en: 'Martyrdom of Imam Sadiq (AS)' }],
    '3-6': [{ fa: 'عید سعید قربان', en: 'Eid al-Adha' }],
    '3-14': [{ fa: 'عید سعید غدیر خم', en: 'Eid al-Ghadir' }],
    '4-3': [{ fa: 'تاسوعای حسینی', en: 'Tasu’a' }],
    '4-4': [{ fa: 'عاشورای حسینی', en: 'Ashura' }],
    '5-13': [{ fa: 'اربعین حسینی', en: 'Arbaeen' }],
    '5-21': [{ fa: 'رحلت رسول اکرم (ص) و شهادت امام حسن مجتبی (ع)', en: 'Demise of Prophet Muhammad (PBUH)' }],
    '5-22': [{ fa: 'شهادت امام رضا (ع)', en: 'Martyrdom of Imam Reza (AS)' }],
    '5-30': [{ fa: 'شهادت امام حسن عسکری (ع)', en: 'Martyrdom of Imam Askari (AS)' }],
    '6-8': [{ fa: 'ولادت رسول اکرم (ص) و امام جعفر صادق (ع)', en: 'Birth of Prophet Muhammad (PBUH)' }],
    '8-22': [{ fa: 'شهادت حضرت فاطمه زهرا (س)', en: 'Martyrdom of Lady Fatimah (SA)' }],
    '10-2': [{ fa: 'ولادت امام علی (ع) و روز پدر', en: 'Birth of Imam Ali (AS) / Father’s Day' }],
    '10-16': [{ fa: 'مبعث حضرت رسول اکرم (ص)', en: 'Mab’ath' }],
    '11-4': [{ fa: 'ولادت حضرت قائم (عج) و نیمه شعبان', en: 'Mid-Sha’ban' }],
    '12-9': [{ fa: 'شهادت حضرت امام علی (ع)', en: 'Martyrdom of Imam Ali (AS)' }],
    '12-19': [{ fa: 'عید سعید فطر', en: 'Eid al-Fitr' }],
    '12-20': [{ fa: 'تعطیل به مناسبت عید سعید فطر', en: 'Eid al-Fitr Holiday' }],
  },
  1406: {
    '1-14': [{ fa: 'شهادت امام جعفر صادق (ع)', en: 'Martyrdom of Imam Sadiq (AS)' }],
    '2-27': [{ fa: 'عید سعید قربان', en: 'Eid al-Adha' }],
    '3-4': [{ fa: 'عید سعید غدیر خم', en: 'Eid al-Ghadir' }],
    '3-24': [{ fa: 'تاسوعای حسینی', en: 'Tasu’a' }],
    '3-25': [{ fa: 'عاشورای حسینی', en: 'Ashura' }],
    '5-2': [{ fa: 'اربعین حسینی', en: 'Arbaeen' }],
    '5-11': [{ fa: 'رحلت رسول اکرم (ص) و شهادت امام حسن مجتبی (ع)', en: 'Demise of Prophet Muhammad (PBUH)' }],
    '5-12': [{ fa: 'شهادت امام رضا (ع)', en: 'Martyrdom of Imam Reza (AS)' }],
    '5-20': [{ fa: 'شهادت امام حسن عسکری (ع)', en: 'Martyrdom of Imam Askari (AS)' }],
    '5-29': [{ fa: 'ولادت رسول اکرم (ص) و امام جعفر صادق (ع)', en: 'Birth of Prophet Muhammad (PBUH)' }],
    '8-11': [{ fa: 'شهادت حضرت فاطمه زهرا (س)', en: 'Martyrdom of Lady Fatimah (SA)' }],
    '9-21': [{ fa: 'ولادت امام علی (ع) و روز پدر', en: 'Birth of Imam Ali (AS) / Father’s Day' }],
    '10-5': [{ fa: 'مبعث حضرت رسول اکرم (ص)', en: 'Mab’ath' }],
    '10-23': [{ fa: 'ولادت حضرت قائم (عج) و نیمه شعبان', en: 'Mid-Sha’ban' }],
    '11-28': [{ fa: 'شهادت حضرت امام علی (ع)', en: 'Martyrdom of Imam Ali (AS)' }],
    '12-8': [{ fa: 'عید سعید فطر', en: 'Eid al-Fitr' }],
    '12-9': [{ fa: 'تعطیل به مناسبت عید سعید فطر', en: 'Eid al-Fitr Holiday' }],
  },
};

const LUNAR_HOLIDAY_MAP_FALLBACK: Record<string, HolidayOccasion> = {
  '1-9': { fa: 'تاسوعای حسینی', en: 'Tasu’a' },
  '1-10': { fa: 'عاشورای حسینی', en: 'Ashura' },
  '2-20': { fa: 'اربعین حسینی', en: 'Arbaeen' },
  '2-28': { fa: 'رحلت رسول اکرم (ص) و شهادت امام حسن مجتبی (ع)', en: 'Demise of Prophet Muhammad (PBUH)' },
  '2-30': { fa: 'شهادت امام رضا (ع)', en: 'Martyrdom of Imam Reza (AS)' },
  '3-8': { fa: 'شهادت امام حسن عسکری (ع)', en: 'Martyrdom of Imam Askari (AS)' },
  '3-17': { fa: 'ولادت رسول اکرم (ص) و امام جعفر صادق (ع)', en: 'Birth of Prophet Muhammad (PBUH)' },
  '6-3': { fa: 'شهادت حضرت فاطمه زهرا (س)', en: 'Martyrdom of Lady Fatimah (SA)' },
  '7-13': { fa: 'ولادت امام علی (ع) و روز پدر', en: 'Birth of Imam Ali (AS) / Father’s Day' },
  '7-27': { fa: 'مبعث حضرت رسول اکرم (ص)', en: 'Mab’ath' },
  '8-15': { fa: 'ولادت حضرت قائم (عج) و نیمه شعبان', en: 'Mid-Sha’ban' },
  '9-21': { fa: 'شهادت حضرت امام علی (ع)', en: 'Martyrdom of Imam Ali (AS)' },
  '10-1': { fa: 'عید سعید فطر', en: 'Eid al-Fitr' },
  '10-2': { fa: 'تعطیل به مناسبت عید سعید فطر', en: 'Eid al-Fitr Holiday' },
  '10-25': { fa: 'شهادت امام جعفر صادق (ع)', en: 'Martyrdom of Imam Sadiq (AS)' },
  '12-10': { fa: 'عید سعید قربان', en: 'Eid al-Adha' },
  '12-18': { fa: 'عید سعید غدیر خم', en: 'Eid al-Ghadir' },
};

let cachedHijriFormatter: Intl.DateTimeFormat | null | undefined;

function getHijriMonthDayFallback(gy: number, gm: number, gd: number): string | null {
  try {
    if (cachedHijriFormatter === undefined) {
      cachedHijriFormatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', {
        month: 'numeric',
        day: 'numeric',
        timeZone: 'UTC',
      });
    }
    if (!cachedHijriFormatter) return null;
    const parts = cachedHijriFormatter.formatToParts(new Date(Date.UTC(gy, gm - 1, gd)));
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (!month || !day) return null;
    return `${Number(month)}-${Number(day)}`;
  } catch {
    cachedHijriFormatter = null;
    return null;
  }
}

export function getIranianDayInfo(jy: number, jm: number, jd: number): IranianDayInfo {
  const isFriday = jalaliDayOfWeek(jy, jm, jd) === 6;
  const key = `${jm}-${jd}`;
  const occasionsFa: string[] = [];
  const occasionsEn: string[] = [];

  const fixed = FIXED_SHAMSI_HOLIDAYS[key];
  if (fixed) {
    occasionsFa.push(fixed.fa);
    occasionsEn.push(fixed.en);
  }

  const yearLunarTable = IRAN_VERIFIED_LUNAR_HOLIDAYS[jy];
  if (yearLunarTable) {
    const matches = yearLunarTable[key] ?? [];
    for (const occ of matches) {
      occasionsFa.push(occ.fa);
      occasionsEn.push(occ.en);
    }
  } else {
    const { gy, gm, gd } = jalaliToGregorian(jy, jm, jd);
    const hijriKey = getHijriMonthDayFallback(gy, gm, gd);
    const lunarFallback = hijriKey ? LUNAR_HOLIDAY_MAP_FALLBACK[hijriKey] : undefined;
    if (lunarFallback) {
      occasionsFa.push(lunarFallback.fa);
      occasionsEn.push(lunarFallback.en);
    }
  }

  const isOfficialHoliday = occasionsFa.length > 0;
  return {
    jy,
    jm,
    jd,
    isFriday,
    isOfficialHoliday,
    isHoliday: isFriday || isOfficialHoliday,
    occasionsFa,
    occasionsEn,
  };
}

export function getIranianDayInfoFromIso(isoDate: string | null | undefined): IranianDayInfo | null {
  const j = isoDateToJalali(isoDate);
  if (!j) return null;
  return getIranianDayInfo(j.jy, j.jm, j.jd);
}

export function getShamsiMonthHolidays(
  jy: number,
  jm: number,
): Array<{ jd: number; isoDate: string; info: IranianDayInfo }> {
  const totalDays = jalaliMonthLength(jy, jm);
  const result: Array<{ jd: number; isoDate: string; info: IranianDayInfo }> = [];
  for (let jd = 1; jd <= totalDays; jd++) {
    const info = getIranianDayInfo(jy, jm, jd);
    if (info.isOfficialHoliday) {
      result.push({ jd, isoDate: jalaliToIsoDate(jy, jm, jd), info });
    }
  }
  return result;
}

