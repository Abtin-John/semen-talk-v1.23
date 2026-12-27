import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import {
  deletePrivateMedia,
  hydrateProfilesMedia,
  resolvePrivateMediaUrl,
  uploadPrivateMedia,
  validateMediaFile,
} from './storage';
import { putLocalMediaBlob } from './localMediaCache';
import type {
  ExpenseSplitMode,
  PartyExpense,
  PartyExpenseShare,
  PartyMedia,
  PartyMemory,
  PartyProposal,
  PartyRsvp,
  PartyRsvpStatus,
  PartyStatus,
  PartyVote,
  Profile,
} from '../types/database';

export function normalizeDigitsToAscii(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

export function formatTomanDots(value: string | number): string {
  if (value === null || value === undefined) return '';
  const rawStr = typeof value === 'number' ? (Number.isFinite(value) ? String(Math.round(value)) : '') : value;
  const ascii = normalizeDigitsToAscii(rawStr);
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return '';
  const stripped = digits.replace(/^0+(?=\d)/, '');
  return stripped.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function parseFormattedNumber(formatted: string | number): number {
  if (typeof formatted === 'number') {
    return Number.isFinite(formatted) ? formatted : 0;
  }
  const ascii = normalizeDigitsToAscii(String(formatted ?? ''));
  const digits = ascii.replace(/\D/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}

const FA_UNITS = ['', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه'];
const FA_TEENS = ['ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
const FA_TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const FA_HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
const FA_SCALES = ['', 'هزار', 'میلیون', 'میلیارد', 'تریلیون'];

function threeDigitsToPersianWords(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0 && FA_HUNDREDS[h]) parts.push(FA_HUNDREDS[h]);
  if (rem >= 10 && rem <= 19) {
    parts.push(FA_TEENS[rem - 10]);
  } else {
    const t = Math.floor(rem / 10);
    const u = rem % 10;
    if (t >= 2 && FA_TENS[t]) parts.push(FA_TENS[t]);
    if (u > 0 && FA_UNITS[u]) parts.push(FA_UNITS[u]);
  }
  return parts.join(' و ');
}

export function numberToPersianWords(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '';
  const rounded = Math.floor(value);
  if (rounded === 0) return 'صفر';
  const groups: string[] = [];
  let n = rounded;
  let scaleIdx = 0;
  while (n > 0 && scaleIdx < FA_SCALES.length) {
    const chunk = n % 1000;
    if (chunk > 0) {
      const words = threeDigitsToPersianWords(chunk);
      const scale = FA_SCALES[scaleIdx];
      groups.unshift(scale ? `${words} ${scale}` : words);
    }
    n = Math.floor(n / 1000);
    scaleIdx += 1;
  }
  return groups.join(' و ');
}

export function extractBankCardDigits(raw: string): string {
  return normalizeDigitsToAscii(raw).replace(/\D/g, '').slice(0, 16);
}

export function formatBankCardNumber(raw: string): string {
  const digits = extractBankCardDigits(raw);
  if (!digits) return '';
  return digits.replace(/(.{4})(?=.)/g, '$1-');
}

const CARD_META_MARKER = ' ||CARD:';

export function encodeExpenseCategoryWithCard(category: string, cardNumber?: string | null): string {
  const cleanCat = (category || 'General').trim() || 'General';
  const digits = cardNumber ? extractBankCardDigits(cardNumber) : '';
  if (!digits) return cleanCat;
  return `${cleanCat}${CARD_META_MARKER}${digits}||`;
}

export function parseExpenseCategory(rawCategory: string | null | undefined): {
  category: string;
  cardNumber: string | null;
} {
  const raw = rawCategory ?? '';
  const idx = raw.indexOf(CARD_META_MARKER);
  if (idx === -1) {
    return { category: raw.trim() || 'General', cardNumber: null };
  }
  const baseCat = raw.slice(0, idx).trim() || 'General';
  const tail = raw.slice(idx + CARD_META_MARKER.length);
  const endIdx = tail.indexOf('||');
  const cardDigits = extractBankCardDigits(endIdx >= 0 ? tail.slice(0, endIdx) : tail);
  return {
    category: baseCat,
    cardNumber: cardDigits ? formatBankCardNumber(cardDigits) : null,
  };
}

export function getPartyStartTimestamp(partyDate: string, startTime: string): number | null {
  if (!partyDate) return null;
  const hhmm = (startTime || '00:00').slice(0, 5);
  const parsed = new Date(`${partyDate}T${hhmm}:00`);
  const ts = parsed.getTime();
  return Number.isFinite(ts) ? ts : null;
}

export function hasPartyStarted(partyDate: string, startTime: string, nowMs = Date.now()): boolean {
  const startTs = getPartyStartTimestamp(partyDate, startTime);
  if (startTs === null) return false;
  return nowMs >= startTs;
}

export function getTimeUntilPartyStart(
  partyDate: string,
  startTime: string,
  nowMs = Date.now(),
): { days: number; hours: number; minutes: number } | null {
  const startTs = getPartyStartTimestamp(partyDate, startTime);
  if (startTs === null || nowMs >= startTs) return null;
  const diffMins = Math.max(1, Math.ceil((startTs - nowMs) / 60000));
  const days = Math.floor(diffMins / (60 * 24));
  const hours = Math.floor((diffMins % (60 * 24)) / 60);
  const minutes = diffMins % 60;
  return { days, hours, minutes };
}

/**
 * Returns the timestamp at which a party's holding window is considered finished:
 * at least 6 hours after start_time and no earlier than the end of the party's calendar day.
 */
export function getPartyEndTimestamp(partyDate: string, startTime: string): number | null {
  const startTs = getPartyStartTimestamp(partyDate, startTime);
  if (startTs === null) return null;
  const endOfDayTs = new Date(`${partyDate}T23:59:59`).getTime();
  const sixHoursAfterStart = startTs + 6 * 60 * 60 * 1000;
  return Number.isFinite(endOfDayTs) ? Math.max(endOfDayTs, sixHoursAfterStart) : sixHoursAfterStart;
}

export function hasPartyFinished(partyDate: string, startTime: string, nowMs = Date.now()): boolean {
  const endTs = getPartyEndTimestamp(partyDate, startTime);
  if (endTs === null) return false;
  return nowMs > endTs;
}

/**
 * Only events that actually happened move to Memories:
 * - Explicitly marked 'completed'
 * - Or 'approved' events whose start countdown has ended (now >= party start_time)
 */
export function isPartyEligibleForMemories(
  party: Pick<PartyProposal, 'status' | 'party_date' | 'start_time'>,
  nowMs = Date.now(),
): boolean {
  if (party.status === 'completed') return true;
  if (party.status === 'approved') {
    return hasPartyStarted(party.party_date, party.start_time, nowMs);
  }
  return false;
}

/**
 * Active upcoming events that have not completed, cancelled, or moved out of Upcoming:
 * - 'approved' events leave Upcoming immediately once their start countdown ends
 * - 'proposed' events remain in Upcoming until their holding window finishes
 */
export function isPartyUpcoming(
  party: Pick<PartyProposal, 'status' | 'party_date' | 'start_time'>,
  nowMs = Date.now(),
): boolean {
  if (party.status === 'completed' || party.status === 'cancelled') return false;
  if (party.status === 'approved') {
    return !hasPartyStarted(party.party_date, party.start_time, nowMs);
  }
  return !hasPartyFinished(party.party_date, party.start_time, nowMs);
}

const SCHEDULE_SUGGESTION_PREFIX = 'SCHEDULE|';
const SCHEDULE_LOC_MARKER = '||LOC:';
const RSVP_LIVE_LOC_MARKER = '||LIVELOC:';

export interface PartyGeoCoords {
  lat: number;
  lng: number;
}

export interface ScheduleSuggestionLocation {
  lat: number;
  lng: number;
  label?: string;
}

export interface RsvpLiveLocation {
  lat: number;
  lng: number;
  updatedAt: string;
  liveUntil: string | null;
}

export function buildGoogleMapsSearchUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function buildGoogleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;
}

export function buildGoogleMapsQueryUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query.trim())}`;
}

export function parseCoordsFromMapLink(rawUrl: string | null | undefined): PartyGeoCoords | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const patterns = [
    /[?&](?:query|q|ll|destination)=(-?\d{1,3}(?:\.\d+)?)\s*(?:,|%2C)\s*(-?\d{1,3}(?:\.\d+)?)/i,
    /@(-?\d{1,3}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/,
    /mlat=(-?\d{1,3}(?:\.\d+)?).*?mlon=(-?\d{1,3}(?:\.\d+)?)/i,
    /#map=\d+\/(-?\d{1,3}(?:\.\d+)?)\/(-?\d{1,3}(?:\.\d+)?)/i,
    /^(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/,
  ];

  for (const re of patterns) {
    const match = trimmed.match(re);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export function encodeScheduleSuggestion(
  isoDate: string,
  time: string,
  note?: string,
  location?: ScheduleSuggestionLocation | null,
): string {
  const cleanNote = (note ?? '').replace(/\|\|LOC:[\s\S]*$/g, '').trim();
  if (
    location &&
    Number.isFinite(location.lat) &&
    Number.isFinite(location.lng)
  ) {
    const locLabel = (location.label ?? '').replace(/\|/g, ' ').trim();
    return `${SCHEDULE_SUGGESTION_PREFIX}${isoDate}|${time.slice(0, 5)}|${cleanNote}${SCHEDULE_LOC_MARKER}${location.lat.toFixed(6)},${location.lng.toFixed(6)}|${locLabel}||`;
  }
  return `${SCHEDULE_SUGGESTION_PREFIX}${isoDate}|${time.slice(0, 5)}|${cleanNote}`;
}

export function parseScheduleSuggestion(raw: string | null | undefined): {
  isoDate: string;
  time: string;
  note: string;
  location: ScheduleSuggestionLocation | null;
} | null {
  if (!raw || !raw.startsWith(SCHEDULE_SUGGESTION_PREFIX)) return null;
  const rest = raw.slice(SCHEDULE_SUGGESTION_PREFIX.length);
  const firstBar = rest.indexOf('|');
  if (firstBar === -1) return null;
  const isoDate = rest.slice(0, firstBar).trim();
  const afterDate = rest.slice(firstBar + 1);
  const secondBar = afterDate.indexOf('|');
  if (secondBar === -1) return null;
  const time = afterDate.slice(0, secondBar).trim();
  const rawNote = afterDate.slice(secondBar + 1).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;

  const locIdx = rawNote.indexOf(SCHEDULE_LOC_MARKER);
  if (locIdx === -1) {
    return { isoDate, time: time || '20:00', note: rawNote, location: null };
  }

  const note = rawNote.slice(0, locIdx).trim();
  const locPart = rawNote.slice(locIdx + SCHEDULE_LOC_MARKER.length);
  const endMarker = locPart.indexOf('||');
  const inner = endMarker >= 0 ? locPart.slice(0, endMarker) : locPart;
  const sep = inner.indexOf('|');
  const coordsText = (sep >= 0 ? inner.slice(0, sep) : inner).trim();
  const label = sep >= 0 ? inner.slice(sep + 1).trim() : '';
  const [latStr, lngStr] = coordsText.split(',');
  const lat = Number(latStr);
  const lng = Number(lngStr);
  const location =
    Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
      ? { lat, lng, label: label || undefined }
      : null;

  return { isoDate, time: time || '20:00', note, location };
}

export function encodeRsvpReasonWithLiveLocation(
  cleanReason: string,
  liveLocation: RsvpLiveLocation | null | undefined,
): string {
  const base = cleanReason.replace(/\s*\|\|LIVELOC:[\s\S]*$/g, '').trim();
  if (
    !liveLocation ||
    !Number.isFinite(liveLocation.lat) ||
    !Number.isFinite(liveLocation.lng)
  ) {
    return base;
  }
  const encodedLoc = `${RSVP_LIVE_LOC_MARKER}${liveLocation.lat.toFixed(6)},${liveLocation.lng.toFixed(6)},${liveLocation.updatedAt},${liveLocation.liveUntil ?? ''}||`;
  return base ? `${base} ${encodedLoc}` : encodedLoc;
}

export function parseRsvpReasonAndLiveLocation(rawReason: string | null | undefined): {
  cleanReason: string;
  liveLocation: RsvpLiveLocation | null;
} {
  const raw = rawReason ?? '';
  const idx = raw.indexOf(RSVP_LIVE_LOC_MARKER);
  if (idx === -1) {
    return { cleanReason: raw.trim(), liveLocation: null };
  }
  const cleanReason = raw.slice(0, idx).trim();
  const tail = raw.slice(idx + RSVP_LIVE_LOC_MARKER.length);
  const endIdx = tail.indexOf('||');
  const inner = endIdx >= 0 ? tail.slice(0, endIdx) : tail;
  const [latStr, lngStr, updatedAt, liveUntil] = inner.split(',');
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return { cleanReason, liveLocation: null };
  }
  return {
    cleanReason,
    liveLocation: {
      lat,
      lng,
      updatedAt: updatedAt || new Date().toISOString(),
      liveUntil: liveUntil ? liveUntil : null,
    },
  };
}

export function isRsvpLiveLocationActive(
  liveLoc: RsvpLiveLocation | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!liveLoc) return false;
  if (!liveLoc.liveUntil) return true;
  const untilMs = new Date(liveLoc.liveUntil).getTime();
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

export function validatePartyRsvpInput(
  status: PartyRsvpStatus,
  reason: string,
  estimatedArrivalTime: string,
): { valid: boolean; reason: string | null; estimatedArrivalTime: string | null } {
  const cleanReason = parseRsvpReasonAndLiveLocation(reason).cleanReason;
  const cleanEta = estimatedArrivalTime.trim();

  if (status === 'coming') {
    return {
      valid: true,
      reason: cleanReason || null,
      estimatedArrivalTime: cleanEta || null,
    };
  }

  if (status === 'late') {
    if (!cleanReason || !cleanEta) {
      return { valid: false, reason: null, estimatedArrivalTime: null };
    }
    return { valid: true, reason: cleanReason, estimatedArrivalTime: cleanEta };
  }

  if (!cleanReason) {
    return { valid: false, reason: null, estimatedArrivalTime: null };
  }
  return { valid: true, reason: cleanReason, estimatedArrivalTime: null };
}

export function calculateEqualSplit(totalAmount: number, participantIds: string[]): Map<string, number> {
  const shares = new Map<string, number>();
  if (participantIds.length === 0 || totalAmount < 0) return shares;
  const count = participantIds.length;
  const baseCents = Math.floor((totalAmount * 100) / count);
  let remainderCents = Math.round(totalAmount * 100) - baseCents * count;

  for (const uid of participantIds) {
    const extra = remainderCents > 0 ? 1 : 0;
    if (remainderCents > 0) remainderCents -= 1;
    shares.set(uid, Number(((baseCents + extra) / 100).toFixed(2)));
  }
  return shares;
}

export function calculateIndividualSplit(
  totalAmount: number,
  participantIds: string[],
  customAmounts: Record<string, number>,
): { valid: boolean; shares: Map<string, number>; error?: string } {
  const shares = new Map<string, number>();
  const uniqueIds = Array.from(new Set(participantIds));
  if (uniqueIds.length === 0 || totalAmount < 0) {
    return { valid: false, shares, error: 'Select at least one participant.' };
  }

  let sumCents = 0;
  for (const uid of uniqueIds) {
    const raw = Number(customAmounts[uid] ?? 0);
    if (!Number.isFinite(raw) || raw < 0) {
      return { valid: false, shares, error: 'Individual share amounts must be non-negative.' };
    }
    const cents = Math.round(raw * 100);
    sumCents += cents;
    shares.set(uid, Number((cents / 100).toFixed(2)));
  }

  const totalCents = Math.round(totalAmount * 100);
  if (Math.abs(sumCents - totalCents) > 1) {
    return {
      valid: false,
      shares,
      error: `Individual shares (${(sumCents / 100).toFixed(2)}) must match total expense (${totalAmount.toFixed(2)}).`,
    };
  }

  return { valid: true, shares };
}

/**
 * Automatically adds a newly-attending user ('coming' | 'late') to all existing
 * equal-split expenses of a party and recalculates every participant's equal share.
 * Individual/custom split expenses are left untouched.
 */
export function recalculateEqualExpenseSharesForNewAttendee(
  expenses: PartyExpense[],
  shares: PartyExpenseShare[],
  partyId: string,
  attendeeUserId: string,
): { updatedShares: PartyExpenseShare[]; changedExpenseIds: string[] } {
  const equalExpenses = expenses.filter(
    (ex) => ex.party_id === partyId && ex.split_mode === 'shared' && ex.amount > 0,
  );
  if (equalExpenses.length === 0) {
    return { updatedShares: shares, changedExpenseIds: [] };
  }

  const sharesByExpense = new Map<string, PartyExpenseShare[]>();
  for (const s of shares) {
    const list = sharesByExpense.get(s.expense_id) ?? [];
    list.push(s);
    sharesByExpense.set(s.expense_id, list);
  }

  const changedExpenseIds: string[] = [];
  const replacements = new Map<string, PartyExpenseShare[]>();

  for (const exp of equalExpenses) {
    const existing = sharesByExpense.get(exp.id) ?? [];
    if (existing.some((s) => s.user_id === attendeeUserId)) {
      continue;
    }

    const participantIds = Array.from(
      new Set([...existing.map((s) => s.user_id), attendeeUserId]),
    );
    const splitMap = calculateEqualSplit(exp.amount, participantIds);
    const existingByUser = new Map(existing.map((s) => [s.user_id, s]));

    const nextRows: PartyExpenseShare[] = participantIds.map((uid) => {
      const prev = existingByUser.get(uid);
      const newOwed = splitMap.get(uid) ?? 0;
      const isPayer = uid === exp.payer_id;
      const isSettled = isPayer ? true : Boolean(prev?.is_settled);
      const amountPaid = isSettled
        ? newOwed
        : Math.min(Number(prev?.amount_paid ?? 0), newOwed);

      return {
        expense_id: exp.id,
        user_id: uid,
        amount_owed: newOwed,
        amount_paid: Number(amountPaid.toFixed(2)),
        is_settled: isSettled,
      };
    });

    replacements.set(exp.id, nextRows);
    changedExpenseIds.push(exp.id);
  }

  if (changedExpenseIds.length === 0) {
    return { updatedShares: shares, changedExpenseIds: [] };
  }

  const changedSet = new Set(changedExpenseIds);
  const keptShares = shares.filter((s) => !changedSet.has(s.expense_id));
  const mergedShares: PartyExpenseShare[] = [...keptShares];
  for (const expId of changedExpenseIds) {
    mergedShares.push(...(replacements.get(expId) ?? []));
  }

  return { updatedShares: mergedShares, changedExpenseIds };
}

export interface PartiesBundle {
  parties: PartyProposal[];
  votes: PartyVote[];
  rsvps: PartyRsvp[];
  expenses: PartyExpense[];
  shares: PartyExpenseShare[];
  memories: PartyMemory[];
  media: PartyMedia[];
  profilesMap: Map<string, Profile>;
}

export async function fetchPartiesBundle(): Promise<PartiesBundle> {
  if (!supabase) throw new Error('Supabase is not configured.');

  const [partiesRes, votesRes, rsvpsRes, expRes, sharesRes, memRes, mediaRes] = await Promise.all([
    supabase.from('party_proposals').select('*').order('party_date', { ascending: true }),
    supabase.from('party_votes').select('*'),
    supabase.from('party_rsvps').select('*'),
    supabase.from('party_expenses').select('*').order('created_at', { ascending: false }),
    supabase.from('party_expense_shares').select('*'),
    supabase.from('party_memories').select('*').order('created_at', { ascending: false }),
    supabase.from('party_media').select('*').order('created_at', { ascending: false }),
  ]);

  if (partiesRes.error) throw new Error(partiesRes.error.message);

  const rawParties = (partiesRes.data ?? []) as PartyProposal[];
  const votes = (votesRes.data ?? []) as PartyVote[];
  const rsvps = (rsvpsRes.data ?? []) as PartyRsvp[];
  const expenses = (expRes.data ?? []) as PartyExpense[];
  const shares = (sharesRes.data ?? []) as PartyExpenseShare[];
  const memories = (memRes.data ?? []) as PartyMemory[];
  const rawMedia = (mediaRes.data ?? []) as PartyMedia[];

  const uidSet = new Set<string>();
  for (const p of rawParties) if (p.creator_id) uidSet.add(p.creator_id);
  for (const r of rsvps) uidSet.add(r.user_id);
  for (const e of expenses) {
    if (e.creator_id) uidSet.add(e.creator_id);
    if (e.payer_id) uidSet.add(e.payer_id);
  }
  for (const s of shares) uidSet.add(s.user_id);
  for (const m of memories) uidSet.add(m.author_id);

  const profilesMap = new Map<string, Profile>();
  const uids = Array.from(uidSet);
  if (uids.length > 0) {
    const { data: profData } = await supabase.from('visible_profiles').select('*').in('id', uids);
    const hydrated = await hydrateProfilesMedia((profData ?? []) as Profile[]);
    for (const prof of hydrated) profilesMap.set(prof.id, prof);
  }

  const [parties, media] = await Promise.all([
    Promise.all(
      rawParties.map(async (p) => ({
        ...p,
        poster_url: await resolvePrivateMediaUrl('party-media', p.poster_url),
      })),
    ),
    Promise.all(
      rawMedia.map(async (item) => ({
        ...item,
        signed_url: await resolvePrivateMediaUrl('party-media', item.storage_path, {
          createdAt: item.created_at,
          isExpired: item.is_expired,
        }),
      })),
    ),
  ]);

  return {
    parties,
    votes,
    rsvps: rsvps.map((r) => ({ ...r, profile: profilesMap.get(r.user_id) })),
    expenses,
    shares,
    memories,
    media,
    profilesMap,
  };
}

export async function createPartyProposal(params: {
  creatorId: string;
  name: string;
  party_date: string;
  start_time: string;
  location: string;
  map_link?: string | null;
  estimated_cost_per_person: number;
  currency: string;
  party_type: string;
  program: string;
  description: string;
  posterFile?: File | null;
}): Promise<PartyProposal> {
  if (!supabase) throw new Error('Supabase is not configured.');

  let posterPath: string | null = null;
  if (params.posterFile) {
    const val = validateMediaFile(params.posterFile, 'image');
    if (!val.valid) throw new Error(val.error ?? 'Invalid poster image.');
    const uploaded = await uploadPrivateMedia('party-media', params.creatorId, params.posterFile, 'poster');
    posterPath = uploaded.storagePath;
  }

  const { data, error } = await supabase
    .from('party_proposals')
    .insert({
      creator_id: params.creatorId,
      name: params.name.trim(),
      party_date: params.party_date,
      start_time: params.start_time,
      location: params.location.trim(),
      map_link: params.map_link?.trim() || null,
      estimated_cost_per_person: Math.max(0, Number(params.estimated_cost_per_person) || 0),
      currency: params.currency.trim() || 'Toman',
      party_type: params.party_type.trim() || 'Gathering',
      program: params.program.trim(),
      description: params.description.trim(),
      poster_url: posterPath,
    })
    .select('*')
    .single();
  if (error || !data) {
    if (posterPath) await deletePrivateMedia('party-media', posterPath);
    throw new Error(error?.message ?? 'Unable to create party proposal.');
  }
  return data as PartyProposal;
}

export async function updatePartyProposal(
  partyId: string,
  patch: Partial<
    Pick<
      PartyProposal,
      | 'name'
      | 'party_date'
      | 'start_time'
      | 'location'
      | 'map_link'
      | 'estimated_cost_per_person'
      | 'currency'
      | 'party_type'
      | 'program'
      | 'description'
      | 'status'
      | 'poster_url'
    >
  >,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_proposals').update(patch).eq('id', partyId);
  if (error) throw new Error(error.message);
}

export async function uploadPartyPoster(
  partyId: string,
  uploaderId: string,
  file: File,
): Promise<string> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const val = validateMediaFile(file, 'image');
  if (!val.valid) throw new Error(val.error ?? 'Invalid poster image.');
  const uploaded = await uploadPrivateMedia('party-media', uploaderId, file, 'poster');
  const { error } = await supabase
    .from('party_proposals')
    .update({ poster_url: uploaded.storagePath })
    .eq('id', partyId);
  if (error) {
    await deletePrivateMedia('party-media', uploaded.storagePath);
    throw new Error(error.message);
  }
  return (await resolvePrivateMediaUrl('party-media', uploaded.storagePath)) ?? uploaded.storagePath;
}

export async function deletePartyProposal(partyId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_proposals').delete().eq('id', partyId);
  if (error) throw new Error(error.message);
}

export async function castPartyVote(params: {
  partyId: string;
  userId: string;
  voteScope?: 'approval' | 'time_location' | 'best_party';
  approve: boolean;
  preferredOption?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_votes').upsert(
    {
      party_id: params.partyId,
      user_id: params.userId,
      vote_scope: params.voteScope ?? 'approval',
      approve: params.approve,
      preferred_option: params.preferredOption?.trim() || null,
    },
    { onConflict: 'party_id,user_id,vote_scope' },
  );
  if (error) throw new Error(error.message);
}

export async function upsertPartyRsvp(params: {
  partyId: string;
  userId: string;
  status: PartyRsvpStatus;
  reason: string;
  estimatedArrivalTime: string;
  liveLocation?: RsvpLiveLocation | null;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const validated = validatePartyRsvpInput(params.status, params.reason, params.estimatedArrivalTime);
  if (!validated.valid) {
    throw new Error('Reason is required for Late/Not Coming, and ETA is required for Late.');
  }

  const finalReason =
    params.status === 'not_coming'
      ? validated.reason
      : encodeRsvpReasonWithLiveLocation(validated.reason ?? '', params.liveLocation) || null;

  const { error } = await supabase.from('party_rsvps').upsert(
    {
      party_id: params.partyId,
      user_id: params.userId,
      status: params.status,
      reason: finalReason,
      estimated_arrival_time: validated.estimatedArrivalTime,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'party_id,user_id' },
  );
  if (error) throw new Error(error.message);

  if (params.status === 'coming' || params.status === 'late') {
    await syncPartyEqualExpensesForNewAttendee(params.partyId, params.userId);
  }
}

export async function syncPartyEqualExpensesForNewAttendee(
  partyId: string,
  attendeeUserId: string,
): Promise<void> {
  if (!supabase) return;

  // Prefer the atomic SECURITY DEFINER RPC (also triggered automatically by DB trigger in migration 0008)
  const { error: rpcErr } = await supabase.rpc('sync_party_equal_expenses_for_attendee', {
    p_party_id: partyId,
    p_user_id: attendeeUserId,
  });
  if (!rpcErr) return;

  // Graceful fallback if migration 0008 hasn't been applied yet (succeeds for expense creators / staff)
  const { data: expData, error: expErr } = await supabase
    .from('party_expenses')
    .select('*')
    .eq('party_id', partyId)
    .eq('split_mode', 'shared')
    .gt('amount', 0);

  if (expErr || !expData || expData.length === 0) return;
  const expenses = expData as PartyExpense[];
  const expIds = expenses.map((e) => e.id);

  const { data: sharesData, error: sharesErr } = await supabase
    .from('party_expense_shares')
    .select('*')
    .in('expense_id', expIds);

  if (sharesErr) return;
  const existingShares = (sharesData ?? []) as PartyExpenseShare[];

  const { updatedShares, changedExpenseIds } = recalculateEqualExpenseSharesForNewAttendee(
    expenses,
    existingShares,
    partyId,
    attendeeUserId,
  );
  if (changedExpenseIds.length === 0) return;

  const changedSet = new Set(changedExpenseIds);
  const rowsToUpsert = updatedShares.filter((s) => changedSet.has(s.expense_id));
  if (rowsToUpsert.length === 0) return;

  await supabase
    .from('party_expense_shares')
    .upsert(rowsToUpsert, { onConflict: 'expense_id,user_id' });
}

export async function setPartyAttendance(
  partyId: string,
  userId: string,
  attended: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('party_rsvps')
    .update({ attended, updated_at: new Date().toISOString() })
    .eq('party_id', partyId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function createPartyExpense(params: {
  partyId: string;
  creatorId: string;
  payerId: string;
  name: string;
  amount: number;
  currency: string;
  category: string;
  payerCard?: string;
  splitMode: ExpenseSplitMode;
  participantIds: string[];
  customAmounts?: Record<string, number>;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const amount = Math.max(0, Number(params.amount) || 0);
  const participants = Array.from(new Set(params.participantIds));

  let shareMap: Map<string, number>;
  if (params.splitMode === 'individual') {
    const res = calculateIndividualSplit(amount, participants, params.customAmounts ?? {});
    if (!res.valid) {
      throw new Error(res.error ?? 'Invalid individual split amounts.');
    }
    shareMap = res.shares;
  } else {
    shareMap = calculateEqualSplit(amount, participants);
  }

  const encodedCategory = encodeExpenseCategoryWithCard(params.category, params.payerCard);

  const { data: exp, error } = await supabase
    .from('party_expenses')
    .insert({
      party_id: params.partyId,
      creator_id: params.creatorId,
      payer_id: params.payerId || params.creatorId,
      name: params.name.trim(),
      amount,
      currency: params.currency.trim() || 'Toman',
      category: encodedCategory,
      split_mode: params.splitMode,
      is_confirmed: (params.payerId || params.creatorId) === params.creatorId,
    })
    .select('*')
    .single();

  if (error || !exp) throw new Error(error?.message ?? 'Unable to create expense.');

  if (participants.length > 0 && amount > 0) {
    const shareRows = participants.map((uid) => ({
      expense_id: exp.id,
      user_id: uid,
      amount_owed: shareMap.get(uid) ?? 0,
      amount_paid: uid === params.payerId ? shareMap.get(uid) ?? 0 : 0,
      is_settled: uid === params.payerId,
    }));
    const { error: shareErr } = await supabase.from('party_expense_shares').insert(shareRows);
    if (shareErr) {
      await supabase.from('party_expenses').delete().eq('id', exp.id);
      throw new Error(shareErr.message);
    }
  }
}

export async function toggleConfirmPartyExpense(
  expenseId: string,
  isConfirmed: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('party_expenses')
    .update({ is_confirmed: isConfirmed })
    .eq('id', expenseId);
  if (error) throw new Error(error.message);
}

export async function toggleSettleExpenseShare(
  expenseId: string,
  userId: string,
  amountOwed: number,
  settled: boolean,
): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase
    .from('party_expense_shares')
    .update({
      is_settled: settled,
      amount_paid: settled ? amountOwed : 0,
    })
    .eq('expense_id', expenseId)
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
}

export async function createPartyMemory(params: {
  partyId: string;
  authorId: string;
  activities: string;
  description: string;
  bestMemory: string;
  eventReview: string;
  rating: number;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_memories').insert({
    party_id: params.partyId,
    author_id: params.authorId,
    activities: params.activities.trim(),
    description: params.description.trim(),
    best_memory: params.bestMemory.trim(),
    event_review: params.eventReview.trim(),
    rating: Math.min(5, Math.max(1, Math.round(params.rating))),
  });
  if (error) throw new Error(error.message);
}

export async function deletePartyMemory(memoryId: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_memories').delete().eq('id', memoryId);
  if (error) throw new Error(error.message);
}

export async function uploadPartyMedia(params: {
  partyId: string;
  uploaderId: string;
  file: File;
  caption?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const val = validateMediaFile(params.file, 'party');
  if (!val.valid) throw new Error(val.error ?? 'Unsupported media file.');

  const uploaded = await uploadPrivateMedia('party-media', params.uploaderId, params.file, 'party');
  const { error } = await supabase.from('party_media').insert({
    party_id: params.partyId,
    uploader_id: params.uploaderId,
    storage_path: uploaded.storagePath,
    media_type: val.category === 'video' ? 'video' : 'photo',
    caption: params.caption?.trim() || null,
    file_size_bytes: uploaded.fileSizeBytes,
  });
  if (error) {
    await deletePrivateMedia('party-media', uploaded.storagePath);
    throw new Error(error.message);
  }
  await putLocalMediaBlob({
    bucket: 'party-media',
    storagePath: uploaded.storagePath,
    mediaCategory: val.category === 'video' ? 'party_video' : 'party_photo',
    mimeType: uploaded.mimeType,
    fileName: uploaded.fileName,
    blob: uploaded.file,
  });
}

export async function deletePartyMedia(mediaId: string, storagePath: string): Promise<void> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { error } = await supabase.from('party_media').delete().eq('id', mediaId);
  if (error) throw new Error(error.message);
  await deletePrivateMedia('party-media', storagePath);
}

export function subscribeToPartyRealtime(onChanged: () => void): () => void {
  if (!supabase) return () => {};
  const client = supabase;
  const channel: RealtimeChannel = client
    .channel('semen-party-hub')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_proposals' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_votes' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_rsvps' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_expenses' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_expense_shares' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_memories' }, onChanged)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'party_media' }, onChanged)
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export const PARTY_STATUS_ORDER: PartyStatus[] = ['proposed', 'approved', 'completed', 'cancelled'];
