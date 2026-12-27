import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterVisibleMessagesForUser, mergeMessagesChronological } from '../src/lib/chat.ts';
import {
  buildDeviceAlertDedupKey,
  isNotificationCategoryEnabled,
  isWithinDndWindow,
  shouldDeduplicateDeviceAlert,
} from '../src/lib/notifications.ts';
import {
  calculateEqualSplit,
  calculateIndividualSplit,
  encodeExpenseCategoryWithCard,
  encodeScheduleSuggestion,
  formatBankCardNumber,
  formatTomanDots,
  hasPartyStarted,
  isPartyEligibleForMemories,
  isPartyUpcoming,
  normalizeDigitsToAscii,
  parseExpenseCategory,
  parseFormattedNumber,
  parseScheduleSuggestion,
  recalculateEqualExpenseSharesForNewAttendee,
  validatePartyRsvpInput,
} from '../src/lib/party.ts';
import {
  formatShamsiDate,
  getIranianDayInfo,
  getShamsiMonthHolidays,
  gregorianToJalali,
  isoDateToJalali,
  jalaliMonthLength,
  jalaliToGregorian,
  jalaliToIsoDate,
} from '../src/lib/jalali.ts';
import { sanitizePostgrestFilterValue } from '../src/lib/search.ts';
import { shouldAutoDownloadMedia, validateMediaFile } from '../src/lib/storage.ts';
import {
  DEFAULT_EXTENDED_PRIVACY_PREFS,
  hashPasscode,
  isValidPasscode,
  normalizePinDigits,
  verifyPasscode,
} from '../src/lib/privacy.ts';
import { cloneDefaultExtendedSettings } from '../src/lib/settingsPrefs.ts';
import {
  EMOJI_TOKEN_REGEX,
  formatSlowModeDuration,
  getAppleEmojiAssetCandidates,
  getRemainingSlowModeSeconds,
  parseTelegramFormattedText,
} from '../src/lib/telegramChat.ts';
import { isIso88591, isValidHeaderToken } from '../src/lib/supabase.ts';
import {
  DEFAULT_STUN_SERVERS,
  buildCallInboxTopic,
  buildCallSessionTopic,
  classifyMediaError,
  computeCallDurationSeconds,
  deduplicateIceCandidateKey,
  formatCallDuration,
  isValidCallStateTransition,
  resolveCallGlare,
  sanitizeIceServerResponse,
  validateSignalPayload,
} from '../src/lib/webrtc.ts';
import {
  isAllowedPushEndpointUrl,
  isSafeNotificationPath,
  urlBase64ToUint8Array,
} from '../src/lib/push.ts';
import {
  formatDirectMessagePushPayload,
  formatPartyInvitePushPayload,
  isAppInBackground,
} from '../src/hooks/useWebPush.ts';
import { translations } from '../src/i18n/translations.ts';
import {
  CHAT_MEDIA_RETENTION_HOURS,
  PARTY_MEDIA_RETENTION_HOURS,
  formatMediaRetentionLabel,
  getRetentionHoursForBucket,
  isMediaExpired,
  isProtectedPermanentBucket,
} from '../src/lib/mediaRetention.ts';
import { makeMediaCacheKey } from '../src/lib/localMediaCache.ts';
import type { ChatMessage, UserSettings } from '../src/types/database.ts';

function makeMsg(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: overrides.id ?? 'm1',
    conversation_id: overrides.conversation_id ?? 'c1',
    group_id: overrides.group_id ?? null,
    discussion_thread_id: overrides.discussion_thread_id ?? null,
    sender_id: overrides.sender_id ?? 'u1',
    type: overrides.type ?? 'text',
    body: overrides.body ?? 'hello',
    reply_to_id: null,
    forwarded_from_id: null,
    metadata: {},
    is_silent: false,
    is_pinned: false,
    is_edited: false,
    edited_at: null,
    scheduled_for: null,
    delivered_at: null,
    deleted_for_all: overrides.deleted_for_all ?? false,
    deleted_by_users: overrides.deleted_by_users ?? [],
    created_at: overrides.created_at ?? '2026-01-01T10:00:00.000Z',
  };
}

describe('SEMEN chat helpers', () => {
  it('merges messages chronologically, deduplicates by id, and strips deleted_for_all updates', () => {
    const m1 = makeMsg({ id: 'b', created_at: '2026-01-01T10:02:00.000Z', body: 'second' });
    const m2 = makeMsg({ id: 'a', created_at: '2026-01-01T10:01:00.000Z', body: 'first' });
    const m1Updated = makeMsg({ id: 'b', created_at: '2026-01-01T10:02:00.000Z', body: 'edited' });
    const m2Deleted = makeMsg({ id: 'a', created_at: '2026-01-01T10:01:00.000Z', deleted_for_all: true });

    const initial = mergeMessagesChronological([m1], [m2]);
    assert.deepEqual(
      initial.map((m) => m.id),
      ['a', 'b'],
    );

    const updated = mergeMessagesChronological(initial, [m1Updated, m2Deleted]);
    assert.equal(updated.length, 1);
    assert.equal(updated[0].body, 'edited');
  });

  it('filters messages deleted for current user or deleted for everyone', () => {
    const msgs = [
      makeMsg({ id: '1' }),
      makeMsg({ id: '2', deleted_for_all: true }),
      makeMsg({ id: '3', deleted_by_users: ['user-a'] }),
      makeMsg({ id: '4', deleted_by_users: ['user-b'] }),
    ];

    const visibleToA = filterVisibleMessagesForUser(msgs, 'user-a');
    assert.deepEqual(
      visibleToA.map((m) => m.id),
      ['1', '4'],
    );
  });

  it('sanitizes PostgREST filter control characters out of search queries', () => {
    assert.equal(sanitizePostgrestFilterValue('alice,id.eq.123)%*'), 'alice id.eq.123');
    assert.equal(sanitizePostgrestFilterValue('  bob_99  '), 'bob_99');
  });

  it('parses Telegram spoilers, code, bold, italic, links, and mentions safely', () => {
    const segs = parseTelegramFormattedText(
      'Hi **Alex**, check `npm test`, *fast* ||secret|| @semen_bot https://example.com/a',
    );
    assert.ok(segs.some((s) => s.type === 'bold' && s.text === 'Alex'));
    assert.ok(segs.some((s) => s.type === 'code' && s.text === 'npm test'));
    assert.ok(segs.some((s) => s.type === 'italic' && s.text === 'fast'));
    assert.ok(segs.some((s) => s.type === 'spoiler' && s.text === 'secret'));
    assert.ok(segs.some((s) => s.type === 'mention' && s.text === '@semen_bot'));
    assert.ok(segs.some((s) => s.type === 'link' && s.href === 'https://example.com/a'));
  });

  it('computes Telegram Slow Mode cooldowns and bilingual duration labels', () => {
    const base = 1_700_000_000_000;
    assert.equal(getRemainingSlowModeSeconds(0, base, base + 1000), 0);
    assert.equal(getRemainingSlowModeSeconds(30, base, base + 12_000), 18);
    assert.equal(getRemainingSlowModeSeconds(30, base, base + 40_000), 0);
    assert.equal(formatSlowModeDuration(60, 'en'), '1m');
    assert.equal(formatSlowModeDuration(60, 'fa'), '1 دقیقه');
  });

  it('resolves Apple iOS 18 emoji CDN candidates and tokenizes iOS 18 ZWJ sequences', () => {
    const smile = getAppleEmojiAssetCandidates('😀');
    assert.ok(smile.some((u) => u.endsWith('/1f600.png')));

    const heart = getAppleEmojiAssetCandidates('❤️');
    assert.ok(heart.some((u) => u.endsWith('/2764-fe0f.png')));

    const phoenix = getAppleEmojiAssetCandidates('🐦‍🔥');
    assert.ok(phoenix.some((u) => u.endsWith('/1f426-200d-1f525.png')));

    const matches = 'Hi 🐦‍🔥 🙂‍↔️ ok'.match(EMOJI_TOKEN_REGEX);
    assert.deepEqual(matches, ['🐦‍🔥', '🙂‍↔️']);
  });
});

describe('SEMEN Party RSVP validation & expense splitter', () => {
  it('enforces DB CHECK constraints on late and not_coming RSVPs', () => {
    assert.equal(validatePartyRsvpInput('coming', '', '').valid, true);
    assert.equal(validatePartyRsvpInput('late', 'Traffic', '').valid, false);
    assert.equal(validatePartyRsvpInput('late', '', '21:30').valid, false);
    assert.deepEqual(validatePartyRsvpInput('late', ' Traffic ', '21:30'), {
      valid: true,
      reason: 'Traffic',
      estimatedArrivalTime: '21:30',
    });
    assert.equal(validatePartyRsvpInput('not_coming', '   ', '').valid, false);
    assert.equal(validatePartyRsvpInput('not_coming', 'Out of town', '').valid, true);
  });

  it('splits amounts accurately across participants including cent remainders', () => {
    const split = calculateEqualSplit(100, ['u1', 'u2', 'u3']);
    assert.equal(split.get('u1'), 33.34);
    assert.equal(split.get('u2'), 33.33);
    assert.equal(split.get('u3'), 33.33);
    const total = Array.from(split.values()).reduce((sum, n) => sum + n, 0);
    assert.equal(Number(total.toFixed(2)), 100);
  });

  it('validates individual expense splits against total expense amount', () => {
    const mismatch = calculateIndividualSplit(100, ['u1', 'u2'], { u1: 40, u2: 50 });
    assert.equal(mismatch.valid, false);

    const exact = calculateIndividualSplit(100, ['u1', 'u2'], { u1: 65.5, u2: 34.5 });
    assert.equal(exact.valid, true);
    assert.equal(exact.shares.get('u1'), 65.5);
    assert.equal(exact.shares.get('u2'), 34.5);
  });

  it('normalizes Persian/Arabic-Indic digits and formats Toman amounts with 3-digit dots', () => {
    assert.equal(normalizeDigitsToAscii('۱۲۳٬۴۵۶'), '123٬456');
    assert.equal(normalizeDigitsToAscii('١٢٣٤٥٦'), '123456');
    assert.equal(formatTomanDots('250000'), '250.000');
    assert.equal(formatTomanDots('۲۵۰۰۰۰'), '250.000');
    assert.equal(formatTomanDots(1250000), '1.250.000');
    assert.equal(formatTomanDots('002500'), '2.500');
    assert.equal(formatTomanDots(''), '');
    assert.equal(parseFormattedNumber('1.250.000'), 1250000);
    assert.equal(parseFormattedNumber('۲.۵۰۰.۰۰۰'), 2500000);
    assert.equal(parseFormattedNumber(''), 0);
  });

  it('formats bank card numbers and persists card metadata inside expense category cleanly', () => {
    assert.equal(formatBankCardNumber('۶۰۳۷۹۹۷۵۱۲۳۴۵۶۷۸'), '6037-9975-1234-5678');
    const encoded = encodeExpenseCategoryWithCard('Food & Drinks', '6037 9975 1234 5678');
    const decoded = parseExpenseCategory(encoded);
    assert.equal(decoded.category, 'Food & Drinks');
    assert.equal(decoded.cardNumber, '6037-9975-1234-5678');

    const plain = parseExpenseCategory('Snacks');
    assert.equal(plain.category, 'Snacks');
    assert.equal(plain.cardNumber, null);
  });

  it('converts Gregorian and Persian Jalali (Shamsi) dates accurately and checks party start gate', () => {
    assert.deepEqual(gregorianToJalali(2026, 3, 21), { jy: 1405, jm: 1, jd: 1 });
    assert.deepEqual(jalaliToGregorian(1405, 1, 1), { gy: 2026, gm: 3, gd: 21 });
    assert.deepEqual(isoDateToJalali('2026-11-14'), { jy: 1405, jm: 8, jd: 23 });
    assert.equal(jalaliToIsoDate(1405, 8, 23), '2026-11-14');
    assert.equal(jalaliMonthLength(1403, 12), 30);
    assert.equal(jalaliMonthLength(1404, 12), 29);
    assert.equal(formatShamsiDate('2026-11-14', 'fa', { numericOnly: true }), '۱۴۰۵/۰۸/۲۳');

    const beforeStart = new Date('2026-11-14T19:59:00').getTime();
    const atStart = new Date('2026-11-14T20:00:00').getTime();
    assert.equal(hasPartyStarted('2026-11-14', '20:00', beforeStart), false);
    assert.equal(hasPartyStarted('2026-11-14', '20:00', atStart), true);

    const encodedSched = encodeScheduleSuggestion('2026-11-20', '21:30', 'Cafe Rooftop');
    assert.deepEqual(parseScheduleSuggestion(encodedSched), {
      isoDate: '2026-11-20',
      time: '21:30',
      note: 'Cafe Rooftop',
    });
  });
});

describe('SEMEN notifications DND & media auto-download policy', () => {
  it('evaluates DND windows including overnight wraparound and category toggles', () => {
    assert.equal(isWithinDndWindow({ dnd_enabled: false, dnd_start: '22:00', dnd_end: '07:00' }), false);
    assert.equal(isWithinDndWindow({ dnd_enabled: true, dnd_start: null, dnd_end: null }), true);

    const lateNight = new Date(2026, 0, 1, 23, 30);
    const morning = new Date(2026, 0, 1, 6, 45);
    const midday = new Date(2026, 0, 1, 13, 0);
    assert.equal(isWithinDndWindow({ dnd_enabled: true, dnd_start: '22:00', dnd_end: '07:00' }, lateNight), true);
    assert.equal(isWithinDndWindow({ dnd_enabled: true, dnd_start: '22:00', dnd_end: '07:00' }, morning), true);
    assert.equal(isWithinDndWindow({ dnd_enabled: true, dnd_start: '22:00', dnd_end: '07:00' }, midday), false);

    const mockSettings = {
      notify_private: true,
      notify_groups: false,
      notify_channels: true,
      notify_mentions: true,
      notify_replies: false,
      notify_requests: true,
      notify_parties: true,
      notify_birthdays: true,
      notify_announcements: true,
    } as UserSettings;
    assert.equal(isNotificationCategoryEnabled('private_message', mockSettings), true);
    assert.equal(isNotificationCategoryEnabled('group_message', mockSettings), false);
    assert.equal(isNotificationCategoryEnabled('reply', mockSettings), false);
    assert.equal(isNotificationCategoryEnabled('message_request', mockSettings), true);
  });

  it('respects max_auto_download_mb threshold in shouldAutoDownloadMedia', () => {
    const prefs = {
      auto_download_wifi: true,
      auto_download_mobile: false,
      auto_download_roaming: false,
      max_auto_download_mb: 5,
    };
    assert.equal(shouldAutoDownloadMedia(2 * 1024 * 1024, prefs), true);
    assert.equal(shouldAutoDownloadMedia(8 * 1024 * 1024, prefs), false);
    assert.equal(shouldAutoDownloadMedia(1024, { ...prefs, auto_download_wifi: false }), false);
  });
});

describe('SEMEN media upload validation & header token safety', () => {
  it('validates image, party, voice, and file limits accurately', () => {
    assert.equal(validateMediaFile({ name: 'pic.png', type: 'image/png', size: 1024 }, 'image').valid, true);
    assert.equal(validateMediaFile({ name: 'bad.exe', type: 'application/octet-stream', size: 1024 }, 'image').valid, false);
    assert.equal(validateMediaFile({ name: 'clip.mp4', type: 'video/mp4', size: 26 * 1024 * 1024 }, 'party').valid, false);
    assert.equal(validateMediaFile({ name: 'note.webm', type: 'audio/webm', size: 4096 }, 'voice').valid, true);
    assert.equal(validateMediaFile({ name: 'doc.pdf', type: 'application/pdf', size: 1024 }, 'chat').valid, true);
    assert.equal(validateMediaFile({ name: 'empty.png', type: 'image/png', size: 0 }, 'image').valid, false);
    assert.deepEqual(validateMediaFile({ name: 'song.mp3', type: 'audio/mpeg', size: 1024 }, 'music'), {
      valid: true,
      category: 'file',
    });
    assert.equal(validateMediaFile({ name: 'notaudio.png', type: 'image/png', size: 1024 }, 'music').valid, false);
    assert.equal(
      validateMediaFile({ name: 'bigsong.mp3', type: 'audio/mp3', size: 26 * 1024 * 1024 }, 'music').valid,
      false,
    );
    assert.deepEqual(validateMediaFile({ name: 'round.webm', type: 'video/webm', size: 2048 }, 'circular_video'), {
      valid: true,
      category: 'circular_video',
    });
    assert.equal(
      validateMediaFile({ name: 'bad.txt', type: 'text/plain', size: 1024 }, 'circular_video').valid,
      false,
    );
  });

  it('validates ISO-8859-1 headers and tokens', () => {
    assert.equal(isIso88591('abc-123'), true);
    assert.equal(isIso88591('سلام'), false);
    assert.equal(isValidHeaderToken('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'), true);
    assert.equal(isValidHeaderToken('has space'), false);
  });

  it('normalizes Persian/Arabic-Indic PIN digits and verifies salted passcodes safely', () => {
    assert.equal(normalizePinDigits('۱۲۳۴'), '1234');
    assert.equal(isValidPasscode('۱۲۳'), false);
    assert.equal(isValidPasscode('۱۲۳۴'), true);
    assert.equal(isValidPasscode('123456'), true);
    assert.equal(isValidPasscode('1234567'), false);

    const hashed = hashPasscode('۱۲۳۴');
    assert.equal(verifyPasscode('1234', hashed), true);
    assert.equal(verifyPasscode('۱۲۳۴', hashed), true);
    assert.equal(verifyPasscode('9999', hashed), false);
    assert.equal(verifyPasscode('1234', null), false);
    assert.equal(DEFAULT_EXTENDED_PRIVACY_PREFS.auto_delete_timer, 'off');
    assert.equal(DEFAULT_EXTENDED_PRIVACY_PREFS.if_away_months, 6);

    const extDefaults = cloneDefaultExtendedSettings();
    assert.equal(extDefaults.chat.message_corner_radius, 16);
    assert.equal(extDefaults.notifications.badge_count_messages, true);
    assert.equal(extDefaults.storage.keep_media, '1m');
    assert.equal(extDefaults.storage.wifi_media.videos, true);
    assert.equal(extDefaults.storage.mobile_media.videos, false);
  });
});

describe('SEMEN bilingual i18n parity', () => {
  it('keeps identical top-level sections and keys between English and Persian bundles', () => {
    const enSections = Object.keys(translations.en).sort();
    const faSections = Object.keys(translations.fa).sort();
    assert.deepEqual(faSections, enSections);

    for (const section of enSections) {
      const enVal = translations.en[section as keyof typeof translations.en];
      const faVal = translations.fa[section as keyof typeof translations.fa];
      if (enVal && typeof enVal === 'object' && !Array.isArray(enVal)) {
        assert.deepEqual(
          Object.keys(faVal as Record<string, unknown>).sort(),
          Object.keys(enVal as Record<string, unknown>).sort(),
          `Mismatch in translations section "${section}"`,
        );
      }
    }
  });
});

describe('SEMEN Party lifecycle & Iranian official holiday calendar', () => {
  it('moves approved events to Memories immediately once start countdown ends and excludes proposed/cancelled past events', () => {
    const now = new Date('2026-11-15T20:00:00').getTime();

    const approvedFuture = { status: 'approved' as const, party_date: '2026-11-15', start_time: '20:01:00' };
    const approvedCountdownEnded = { status: 'approved' as const, party_date: '2026-11-15', start_time: '20:00:00' };
    const approvedFinished = { status: 'approved' as const, party_date: '2026-11-10', start_time: '20:00:00' };
    const proposedFinished = { status: 'proposed' as const, party_date: '2026-11-10', start_time: '20:00:00' };
    const cancelledFinished = { status: 'cancelled' as const, party_date: '2026-11-10', start_time: '20:00:00' };
    const explicitlyCompleted = { status: 'completed' as const, party_date: '2026-11-20', start_time: '20:00:00' };

    assert.equal(isPartyUpcoming(approvedFuture, now), true);
    assert.equal(isPartyEligibleForMemories(approvedFuture, now), false);

    assert.equal(isPartyUpcoming(approvedCountdownEnded, now), false);
    assert.equal(isPartyEligibleForMemories(approvedCountdownEnded, now), true);

    assert.equal(isPartyUpcoming(approvedFinished, now), false);
    assert.equal(isPartyEligibleForMemories(approvedFinished, now), true);

    assert.equal(isPartyUpcoming(proposedFinished, now), false);
    assert.equal(isPartyEligibleForMemories(proposedFinished, now), false);

    assert.equal(isPartyUpcoming(cancelledFinished, now), false);
    assert.equal(isPartyEligibleForMemories(cancelledFinished, now), false);

    assert.equal(isPartyUpcoming(explicitlyCompleted, now), false);
    assert.equal(isPartyEligibleForMemories(explicitlyCompleted, now), true);
  });

  it('automatically adds late-RSVPing attendee to equal-split party expenses and leaves individual expenses untouched', () => {
    const nowIso = '2026-11-15T12:00:00.000Z';
    const expenses = [
      {
        id: 'exp-equal',
        party_id: 'party-1',
        creator_id: 'u1',
        payer_id: 'u1',
        name: 'Dinner',
        amount: 300000,
        currency: 'Toman',
        category: 'Food',
        split_mode: 'shared' as const,
        is_confirmed: true,
        confirmed_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      },
      {
        id: 'exp-individual',
        party_id: 'party-1',
        creator_id: 'u1',
        payer_id: 'u1',
        name: 'Drinks',
        amount: 100000,
        currency: 'Toman',
        category: 'Food',
        split_mode: 'individual' as const,
        is_confirmed: true,
        confirmed_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ];
    const shares = [
      { expense_id: 'exp-equal', user_id: 'u1', amount_owed: 150000, amount_paid: 150000, is_settled: true },
      { expense_id: 'exp-equal', user_id: 'u2', amount_owed: 150000, amount_paid: 0, is_settled: false },
      { expense_id: 'exp-individual', user_id: 'u1', amount_owed: 40000, amount_paid: 40000, is_settled: true },
      { expense_id: 'exp-individual', user_id: 'u2', amount_owed: 60000, amount_paid: 0, is_settled: false },
    ];

    const res = recalculateEqualExpenseSharesForNewAttendee(expenses, shares, 'party-1', 'u3');
    assert.deepEqual(res.changedExpenseIds, ['exp-equal']);

    const equalShares = res.updatedShares.filter((s) => s.expense_id === 'exp-equal');
    assert.equal(equalShares.length, 3);
    assert.deepEqual(
      equalShares.map((s) => ({ u: s.user_id, owed: s.amount_owed, paid: s.amount_paid, settled: s.is_settled })),
      [
        { u: 'u1', owed: 100000, paid: 100000, settled: true },
        { u: 'u2', owed: 100000, paid: 0, settled: false },
        { u: 'u3', owed: 100000, paid: 0, settled: false },
      ],
    );

    const individualShares = res.updatedShares.filter((s) => s.expense_id === 'exp-individual');
    assert.equal(individualShares.length, 2);
    assert.equal(individualShares.find((s) => s.user_id === 'u2')?.amount_owed, 60000);

    // Idempotent if called again for an already-included attendee
    const secondPass = recalculateEqualExpenseSharesForNewAttendee(expenses, res.updatedShares, 'party-1', 'u3');
    assert.deepEqual(secondPass.changedExpenseIds, []);
  });

  it('detects official Iranian solar, lunar, and Friday holidays accurately for 1405', () => {
    const nowruzAndFitr = getIranianDayInfo(1405, 1, 1);
    assert.equal(nowruzAndFitr.isOfficialHoliday, true);
    assert.equal(nowruzAndFitr.isHoliday, true);
    assert.ok(nowruzAndFitr.occasionsFa.length >= 2);

    const fatimiyyahFriday = getIranianDayInfo(1405, 8, 22);
    assert.equal(fatimiyyahFriday.isFriday, true);
    assert.equal(fatimiyyahFriday.isOfficialHoliday, true);

    const normalSaturday = getIranianDayInfo(1405, 8, 23);
    assert.equal(normalSaturday.isFriday, false);
    assert.equal(normalSaturday.isOfficialHoliday, false);
    assert.equal(normalSaturday.isHoliday, false);

    const tirHolidays = getShamsiMonthHolidays(1405, 4);
    assert.deepEqual(
      tirHolidays.map((h) => h.jd),
      [3, 4],
    );
  });
});

describe('SEMEN WebRTC 1-to-1 calling engine & signaling validation', () => {
  const USER_A = '11111111-1111-4111-8111-111111111111';
  const USER_B = '22222222-2222-4222-8222-222222222222';
  const CONV_ID = '33333333-3333-4333-8333-333333333333';
  const CALL_ID = '44444444-4444-4444-8444-444444444444';

  it('enforces valid call state transitions across all 11 states', () => {
    assert.equal(isValidCallStateTransition('idle', 'initiating'), true);
    assert.equal(isValidCallStateTransition('idle', 'ringing'), true);
    assert.equal(isValidCallStateTransition('initiating', 'ringing'), true);
    assert.equal(isValidCallStateTransition('ringing', 'accepted'), true);
    assert.equal(isValidCallStateTransition('accepted', 'connecting'), true);
    assert.equal(isValidCallStateTransition('connecting', 'connected'), true);
    assert.equal(isValidCallStateTransition('connected', 'reconnecting'), true);
    assert.equal(isValidCallStateTransition('reconnecting', 'connected'), true);
    assert.equal(isValidCallStateTransition('connected', 'ended'), true);
    assert.equal(isValidCallStateTransition('ringing', 'rejected'), true);
    assert.equal(isValidCallStateTransition('ringing', 'missed'), true);
    assert.equal(isValidCallStateTransition('connecting', 'failed'), true);
    assert.equal(isValidCallStateTransition('ended', 'idle'), true);

    // Invalid jumps must be rejected
    assert.equal(isValidCallStateTransition('idle', 'connected'), false);
    assert.equal(isValidCallStateTransition('idle', 'accepted'), false);
    assert.equal(isValidCallStateTransition('ended', 'connected'), false);
    assert.equal(isValidCallStateTransition('rejected', 'ringing'), false);
    assert.equal(isValidCallStateTransition('missed', 'accepted'), false);
  });

  it('resolves simultaneous outgoing call glare deterministically and symmetrically', () => {
    const decisionA = resolveCallGlare(USER_A, USER_B);
    const decisionB = resolveCallGlare(USER_B, USER_A);
    assert.equal(decisionA, 'keep_local');
    assert.equal(decisionB, 'accept_remote');
  });

  it('validates signaling payloads strictly and rejects spoofed or malformed events', () => {
    const validInvite = validateSignalPayload(
      'call:invite',
      {
        callId: CALL_ID,
        conversationId: CONV_ID,
        callerId: USER_A,
        receiverId: USER_B,
        callType: 'video',
        callerName: 'Alice',
        callerUsername: 'alice',
        callerAvatarUrl: 'https://example.com/a.png',
        timestamp: Date.now(),
      },
      USER_B,
    );
    assert.ok(validInvite && validInvite.event === 'call:invite');
    assert.equal(validInvite.callerAvatarUrl, 'https://example.com/a.png');

    // Reject javascript: avatar URL scheme by stripping to null
    const unsafeAvatarInvite = validateSignalPayload(
      'call:invite',
      {
        callId: CALL_ID,
        conversationId: CONV_ID,
        callerId: USER_A,
        receiverId: USER_B,
        callType: 'audio',
        callerAvatarUrl: 'javascript:alert(1)',
        timestamp: Date.now(),
      },
      USER_B,
    );
    assert.ok(unsafeAvatarInvite && unsafeAvatarInvite.event === 'call:invite');
    assert.equal(unsafeAvatarInvite.callerAvatarUrl, null);

    // Reject spoofed receiverId, self-calls, malformed UUIDs, and oversized SDPs
    assert.equal(
      validateSignalPayload(
        'call:invite',
        {
          callId: CALL_ID,
          conversationId: CONV_ID,
          callerId: USER_A,
          receiverId: USER_A,
          callType: 'audio',
        },
        USER_A,
      ),
      null,
    );
    assert.equal(
      validateSignalPayload(
        'call:invite',
        {
          callId: 'not-a-uuid',
          conversationId: CONV_ID,
          callerId: USER_A,
          receiverId: USER_B,
          callType: 'audio',
        },
        USER_B,
      ),
      null,
    );
    assert.equal(
      validateSignalPayload(
        'call:offer',
        {
          callId: CALL_ID,
          conversationId: CONV_ID,
          senderId: USER_A,
          receiverId: USER_B,
          sdp: 'x'.repeat(70_000),
        },
        USER_B,
      ),
      null,
    );

    const validIce = validateSignalPayload(
      'call:ice',
      {
        callId: CALL_ID,
        conversationId: CONV_ID,
        senderId: USER_A,
        receiverId: USER_B,
        candidate: {
          candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54400 typ host',
          sdpMid: '0',
          sdpMLineIndex: 0,
        },
      },
      USER_B,
    );
    assert.ok(validIce && validIce.event === 'call:ice');
  });

  it('builds private channel topics and deduplicates ICE candidates', () => {
    assert.equal(buildCallInboxTopic(USER_A), `call-inbox:${USER_A}`);
    assert.equal(buildCallSessionTopic(CONV_ID, CALL_ID), `call-session:${CONV_ID}:${CALL_ID}`);

    const k1 = deduplicateIceCandidateKey({
      candidate: 'candidate:1 1 UDP 2122252543 192.0.2.1 54400 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    });
    const k2 = deduplicateIceCandidateKey({
      candidate: '  candidate:1 1 UDP 2122252543 192.0.2.1 54400 typ host  ',
      sdpMid: '0',
      sdpMLineIndex: 0,
    });
    assert.equal(k1, k2);
    assert.equal(deduplicateIceCandidateKey({ candidate: '   ' }), null);
  });

  it('classifies media permission and hardware errors accurately', () => {
    assert.equal(classifyMediaError({ name: 'NotAllowedError' }, 'video'), 'permission_denied');
    assert.equal(classifyMediaError({ name: 'NotFoundError' }, 'video'), 'no_camera');
    assert.equal(classifyMediaError({ name: 'NotFoundError' }, 'audio'), 'no_microphone');
    assert.equal(classifyMediaError({ name: 'NotReadableError' }, 'audio'), 'device_in_use');
    assert.equal(classifyMediaError(new Error('other'), 'audio'), 'unknown');
  });

  it('sanitizes ICE server responses and falls back to default STUN when malformed', () => {
    const fallback = sanitizeIceServerResponse(null);
    assert.equal(fallback.turnConfigured, false);
    assert.equal(fallback.iceServers.length, DEFAULT_STUN_SERVERS.length);

    const sanitized = sanitizeIceServerResponse({
      turnConfigured: true,
      iceServers: [
        { urls: 'http://evil.example.com' },
        { urls: 'stun:stun.l.google.com:19302' },
        {
          urls: ['turn:turn.example.com:3478?transport=udp', 'turns:turn.example.com:5349?transport=tcp'],
          username: 'ephemeral-user',
          credential: 'ephemeral-cred',
        },
      ],
    });
    assert.equal(sanitized.turnConfigured, true);
    assert.equal(sanitized.iceServers.length, 2);
  });

  it('computes wall-clock call duration seconds and formats MM:SS / HH:MM:SS cleanly', () => {
    assert.equal(computeCallDurationSeconds(null, 50_000), 0);
    assert.equal(computeCallDurationSeconds(10_000, 9_500), 0);
    assert.equal(computeCallDurationSeconds(10_000, 15_999), 5);
    assert.equal(computeCallDurationSeconds(10_000, 75_250), 65);

    assert.equal(formatCallDuration(-3), '00:00');
    assert.equal(formatCallDuration(0), '00:00');
    assert.equal(formatCallDuration(9), '00:09');
    assert.equal(formatCallDuration(65), '01:05');
    assert.equal(formatCallDuration(3599), '59:59');
    assert.equal(formatCallDuration(3661), '01:01:01');
  });
});

describe('SEMEN Web Push & PushManager helpers', () => {
  it('decodes URL-safe base64 VAPID public keys accurately into Uint8Array', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8td29ybGRfMTIz');
    assert.ok(bytes instanceof Uint8Array);
    assert.equal(Buffer.from(bytes).toString('utf8'), 'Hello-world_123');
  });

  it('allows only HTTPS endpoints from trusted browser push providers and blocks SSRF targets', () => {
    assert.equal(
      isAllowedPushEndpointUrl('https://fcm.googleapis.com/fcm/send/abc123'),
      true,
    );
    assert.equal(
      isAllowedPushEndpointUrl('https://web.push.apple.com/QABCD1234'),
      true,
    );
    assert.equal(
      isAllowedPushEndpointUrl('https://updates.push.services.mozilla.com/wpush/v2/xyz'),
      true,
    );
    assert.equal(
      isAllowedPushEndpointUrl('https://wns2-bn3p.notify.windows.com/w/?token=abc'),
      true,
    );

    // Block non-HTTPS, loopback, metadata IPs, and untrusted hosts
    assert.equal(isAllowedPushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc'), false);
    assert.equal(isAllowedPushEndpointUrl('https://169.254.169.254/latest/meta-data'), false);
    assert.equal(isAllowedPushEndpointUrl('https://localhost:3000/push'), false);
    assert.equal(isAllowedPushEndpointUrl('https://evil.example.com/hook'), false);
  });

  it('sanitizes notification click paths to safe relative same-origin routes', () => {
    assert.equal(isSafeNotificationPath('/app/chats?c=123'), '/app/chats?c=123');
    assert.equal(isSafeNotificationPath('//evil.example.com/phish'), '/app/chats');
    assert.equal(isSafeNotificationPath('https://evil.example.com'), '/app/chats');
    assert.equal(isSafeNotificationPath('javascript:alert(1)'), '/app/chats');
    assert.equal(isSafeNotificationPath(null), '/app/chats');
  });

  it('detects background state, formats DM & party invite notifications, and deduplicates alerts', () => {
    assert.equal(
      isAppInBackground({ visibilityState: 'hidden', hasFocus: () => true }),
      true,
    );
    assert.equal(
      isAppInBackground({ visibilityState: 'visible', hasFocus: () => false }),
      true,
    );
    assert.equal(
      isAppInBackground({ visibilityState: 'visible', hasFocus: () => true }),
      false,
    );

    const dmPayload = formatDirectMessagePushPayload(
      { id: 'm-99', conversation_id: 'conv-7', type: 'text', body: '  Hello   there!  ' },
      '@sara',
      true,
    );
    assert.deepEqual(dmPayload, {
      title: '@sara',
      body: 'Hello there!',
      tag: 'dm:m-99',
      url: '/app/chats?c=conv-7',
    });

    const hiddenDmPayload = formatDirectMessagePushPayload(
      { id: 'm-100', conversation_id: 'conv-7', type: 'text', body: 'Secret message' },
      '@sara',
      false,
    );
    assert.equal(hiddenDmPayload.body, '');

    const partyPayload = formatPartyInvitePushPayload(
      { id: 'p-42', name: 'Rooftop Night', party_date: '2026-12-01', location: 'Tehran' },
      true,
    );
    assert.deepEqual(partyPayload, {
      title: 'Rooftop Night',
      body: '2026-12-01 · Tehran',
      tag: 'party-invite:p-42',
      url: '/app/party?p=p-42',
    });

    const dedupKey = buildDeviceAlertDedupKey('private_message', '/app/chats?c=conv-7', 'n-1');
    assert.equal(dedupKey, 'dm-conv:conv-7');
    assert.equal(shouldDeduplicateDeviceAlert(dedupKey, 8_000, 10_000), false);
    assert.equal(shouldDeduplicateDeviceAlert(dedupKey, 8_000, 12_000), true);
    assert.equal(shouldDeduplicateDeviceAlert(dedupKey, 8_000, 20_000), false);
  });

  it('enforces 48h chat retention, 7d party retention, and permanent avatar protection', () => {
    assert.equal(CHAT_MEDIA_RETENTION_HOURS, 48);
    assert.equal(PARTY_MEDIA_RETENTION_HOURS, 168);

    assert.equal(isProtectedPermanentBucket('avatars'), true);
    assert.equal(isProtectedPermanentBucket('covers'), true);
    assert.equal(isProtectedPermanentBucket('chat-media'), false);
    assert.equal(isProtectedPermanentBucket('voice-notes'), false);
    assert.equal(isProtectedPermanentBucket('party-media'), false);

    assert.equal(getRetentionHoursForBucket('avatars'), null);
    assert.equal(getRetentionHoursForBucket('covers'), null);
    assert.equal(getRetentionHoursForBucket('chat-media'), 48);
    assert.equal(getRetentionHoursForBucket('voice-notes'), 48);
    assert.equal(getRetentionHoursForBucket('party-media'), 168);

    const baseNow = Date.UTC(2026, 10, 25, 12, 0, 0);
    const hoursAgo = (h: number) => new Date(baseNow - h * 3_600_000).toISOString();

    // Avatars & covers NEVER expire regardless of age or flag
    assert.equal(
      isMediaExpired({ bucket: 'avatars', createdAt: hoursAgo(5000), isExpired: true, nowMs: baseNow }),
      false,
    );
    assert.equal(
      isMediaExpired({ bucket: 'covers', createdAt: hoursAgo(5000), isExpired: true, nowMs: baseNow }),
      false,
    );
    assert.equal(
      formatMediaRetentionLabel({ bucket: 'avatars', createdAt: hoursAgo(10), lang: 'fa', nowMs: baseNow }),
      null,
    );

    // Chat media & voice notes expire strictly at >= 48 hours
    assert.equal(
      isMediaExpired({ bucket: 'chat-media', createdAt: hoursAgo(47), nowMs: baseNow }),
      false,
    );
    assert.equal(
      isMediaExpired({ bucket: 'voice-notes', createdAt: hoursAgo(48), nowMs: baseNow }),
      true,
    );

    // Party media expires strictly at >= 168 hours (7 days)
    assert.equal(
      isMediaExpired({ bucket: 'party-media', createdAt: hoursAgo(167), nowMs: baseNow }),
      false,
    );
    assert.equal(
      isMediaExpired({ bucket: 'party-media', createdAt: hoursAgo(168), nowMs: baseNow }),
      true,
    );

    const activeChatLabel = formatMediaRetentionLabel({
      bucket: 'chat-media',
      createdAt: hoursAgo(10),
      lang: 'en',
      nowMs: baseNow,
    });
    assert.ok(activeChatLabel);
    assert.equal(activeChatLabel.expired, false);
    assert.equal(activeChatLabel.hoursRemaining, 38);

    const expiredPartyLabel = formatMediaRetentionLabel({
      bucket: 'party-media',
      createdAt: hoursAgo(170),
      lang: 'fa',
      nowMs: baseNow,
    });
    assert.ok(expiredPartyLabel);
    assert.equal(expiredPartyLabel.expired, true);

    assert.equal(makeMediaCacheKey('voice-notes', 'u1/voice-1.webm'), 'voice-notes:u1/voice-1.webm');
  });
});





