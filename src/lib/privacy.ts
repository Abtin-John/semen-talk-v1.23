export type ExtendedVisibilityLevel = 'everyone' | 'contacts' | 'nobody';
export type RestrictedVisibilityLevel = 'everyone' | 'contacts';
export type CallsP2PLevel = 'always' | 'contacts' | 'never';
export type AutoDeleteTimer = 'off' | '1d' | '1w' | '1m' | '3m';
export type IfAwayMonths = 1 | 3 | 6 | 12 | 18 | 24;
export type PasscodeTimeoutMinutes = 0 | 1 | 5 | 60 | 300;

export type PrivacyExceptionCategory =
  | 'last_seen'
  | 'avatar'
  | 'birthday'
  | 'bio'
  | 'forwarded'
  | 'calls'
  | 'voice_messages'
  | 'messages'
  | 'invites'
  | 'stories';

export interface PrivacyExceptionRule {
  alwaysAllow: string[];
  neverAllow: string[];
}

export type PrivacyExceptionsMap = Record<PrivacyExceptionCategory, PrivacyExceptionRule>;

export interface ExtendedPrivacyPrefs {
  auto_delete_timer: AutoDeleteTimer;
  bio_visibility: ExtendedVisibilityLevel;
  forwarded_messages_visibility: ExtendedVisibilityLevel;
  calls_visibility: ExtendedVisibilityLevel;
  calls_p2p: CallsP2PLevel;
  voice_messages_visibility: ExtendedVisibilityLevel;
  messages_visibility: RestrictedVisibilityLevel;
  invites_visibility: RestrictedVisibilityLevel;
  stories_visibility: ExtendedVisibilityLevel;
  hide_read_time: boolean;
  if_away_months: IfAwayMonths;
  sync_contacts: boolean;
  suggest_frequent_contacts: boolean;
  link_previews_enabled: boolean;
  sensitive_content_filtering: boolean;
  two_factor_hint: string;
  two_factor_recovery_email: string;
  passcode_hash: string | null;
  passcode_timeout_minutes: PasscodeTimeoutMinutes;
  passcode_quick_unlock: boolean;
  exceptions: PrivacyExceptionsMap;
}

const EXCEPTION_CATEGORIES: PrivacyExceptionCategory[] = [
  'last_seen',
  'avatar',
  'birthday',
  'bio',
  'forwarded',
  'calls',
  'voice_messages',
  'messages',
  'invites',
  'stories',
];

function createEmptyExceptions(): PrivacyExceptionsMap {
  return {
    last_seen: { alwaysAllow: [], neverAllow: [] },
    avatar: { alwaysAllow: [], neverAllow: [] },
    birthday: { alwaysAllow: [], neverAllow: [] },
    bio: { alwaysAllow: [], neverAllow: [] },
    forwarded: { alwaysAllow: [], neverAllow: [] },
    calls: { alwaysAllow: [], neverAllow: [] },
    voice_messages: { alwaysAllow: [], neverAllow: [] },
    messages: { alwaysAllow: [], neverAllow: [] },
    invites: { alwaysAllow: [], neverAllow: [] },
    stories: { alwaysAllow: [], neverAllow: [] },
  };
}

export const DEFAULT_EXTENDED_PRIVACY_PREFS: ExtendedPrivacyPrefs = {
  auto_delete_timer: 'off',
  bio_visibility: 'everyone',
  forwarded_messages_visibility: 'everyone',
  calls_visibility: 'everyone',
  calls_p2p: 'contacts',
  voice_messages_visibility: 'everyone',
  messages_visibility: 'everyone',
  invites_visibility: 'everyone',
  stories_visibility: 'everyone',
  hide_read_time: false,
  if_away_months: 6,
  sync_contacts: true,
  suggest_frequent_contacts: true,
  link_previews_enabled: true,
  sensitive_content_filtering: true,
  two_factor_hint: '',
  two_factor_recovery_email: '',
  passcode_hash: null,
  passcode_timeout_minutes: 5,
  passcode_quick_unlock: false,
  exceptions: createEmptyExceptions(),
};

const STORAGE_PREFIX = 'semen.privacy_prefs.v1.';
const LOCK_SESSION_PREFIX = 'semen.app_locked.v1.';
const LAST_ACTIVE_PREFIX = 'semen.last_active.v1.';

export function normalizePinDigits(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/\D/g, '');
}

export function isValidPasscode(pin: string): boolean {
  const normalized = normalizePinDigits(pin);
  return /^\d{4,6}$/.test(normalized);
}

/**
 * Pure deterministic salted digest suitable for synchronous browser & Node test verification
 * of local screen-lock passcodes (not used for server auth).
 */
export function hashPasscode(pin: string): string {
  const normalized = normalizePinDigits(pin);
  const input = `semen-passcode-v1:${normalized}:lock`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + (i << 3);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}-${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function verifyPasscode(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash) return false;
  const normalized = normalizePinDigits(pin);
  if (!isValidPasscode(normalized)) return false;
  return hashPasscode(normalized) === storedHash;
}

function mergeExceptions(raw: unknown): PrivacyExceptionsMap {
  const base = createEmptyExceptions();
  if (!raw || typeof raw !== 'object') return base;
  const source = raw as Record<string, unknown>;
  for (const cat of EXCEPTION_CATEGORIES) {
    const entry = source[cat];
    if (entry && typeof entry === 'object') {
      const rule = entry as { alwaysAllow?: unknown; neverAllow?: unknown };
      base[cat] = {
        alwaysAllow: Array.isArray(rule.alwaysAllow)
          ? rule.alwaysAllow.filter((id): id is string => typeof id === 'string')
          : [],
        neverAllow: Array.isArray(rule.neverAllow)
          ? rule.neverAllow.filter((id): id is string => typeof id === 'string')
          : [],
      };
    }
  }
  return base;
}

export function loadPrivacyPrefs(userId: string | null | undefined): ExtendedPrivacyPrefs {
  if (!userId || typeof window === 'undefined') {
    return {
      ...DEFAULT_EXTENDED_PRIVACY_PREFS,
      exceptions: createEmptyExceptions(),
    };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) {
      return {
        ...DEFAULT_EXTENDED_PRIVACY_PREFS,
        exceptions: createEmptyExceptions(),
      };
    }
    const parsed = JSON.parse(raw) as Partial<ExtendedPrivacyPrefs>;
    return {
      ...DEFAULT_EXTENDED_PRIVACY_PREFS,
      ...parsed,
      exceptions: mergeExceptions(parsed.exceptions),
    };
  } catch {
    return {
      ...DEFAULT_EXTENDED_PRIVACY_PREFS,
      exceptions: createEmptyExceptions(),
    };
  }
}

export function savePrivacyPrefs(
  userId: string | null | undefined,
  patch: Partial<ExtendedPrivacyPrefs>,
): ExtendedPrivacyPrefs {
  const current = loadPrivacyPrefs(userId);
  const next: ExtendedPrivacyPrefs = {
    ...current,
    ...patch,
    exceptions: patch.exceptions ? mergeExceptions(patch.exceptions) : current.exceptions,
  };
  if (userId && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(next));
      window.dispatchEvent(
        new CustomEvent('semen:privacy-updated', { detail: { userId } }),
      );
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return next;
}

export function updatePrivacyExceptionRule(
  userId: string | null | undefined,
  category: PrivacyExceptionCategory,
  rule: PrivacyExceptionRule,
): ExtendedPrivacyPrefs {
  const current = loadPrivacyPrefs(userId);
  const dedupAlways = Array.from(new Set(rule.alwaysAllow));
  const dedupNever = Array.from(new Set(rule.neverAllow)).filter((id) => !dedupAlways.includes(id));
  return savePrivacyPrefs(userId, {
    exceptions: {
      ...current.exceptions,
      [category]: {
        alwaysAllow: dedupAlways,
        neverAllow: dedupNever,
      },
    },
  });
}

export function isSessionLocked(userId: string | null | undefined): boolean {
  if (!userId || typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(`${LOCK_SESSION_PREFIX}${userId}`) === '1';
  } catch {
    return false;
  }
}

export function setSessionLocked(userId: string | null | undefined, locked: boolean): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    if (locked) {
      window.sessionStorage.setItem(`${LOCK_SESSION_PREFIX}${userId}`, '1');
    } else {
      window.sessionStorage.removeItem(`${LOCK_SESSION_PREFIX}${userId}`);
      updateLastActiveTimestamp(userId);
    }
    window.dispatchEvent(
      new CustomEvent('semen:app-lock', { detail: { userId, locked } }),
    );
  } catch {
    // Ignore storage errors
  }
}

export function updateLastActiveTimestamp(userId: string | null | undefined): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${LAST_ACTIVE_PREFIX}${userId}`, String(Date.now()));
  } catch {
    // Ignore storage errors
  }
}

export function shouldAutoLockOnElapsed(
  userId: string | null | undefined,
  timeoutMinutes: PasscodeTimeoutMinutes,
  nowMs: number = Date.now(),
): boolean {
  if (!userId || typeof window === 'undefined') return false;
  if (timeoutMinutes === 0) return false;
  try {
    const raw = window.localStorage.getItem(`${LAST_ACTIVE_PREFIX}${userId}`);
    if (!raw) return false;
    const lastMs = Number(raw);
    if (!Number.isFinite(lastMs) || lastMs <= 0) return false;
    return nowMs - lastMs >= timeoutMinutes * 60 * 1000;
  } catch {
    return false;
  }
}
