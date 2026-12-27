import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanEnvString(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

const ASCII_PRINTABLE_NO_SPACE = /^[\x21-\x7E]+$/;
const ISO_8859_1_ONLY = /^[\x00-\xFF]*$/;

export function isIso88591(value: string): boolean {
  return ISO_8859_1_ONLY.test(value);
}

export function isValidHeaderToken(value: string): boolean {
  return value.length > 0 && ASCII_PRINTABLE_NO_SPACE.test(value);
}

function isValidSupabaseUrl(value: string): boolean {
  if (!value || !ASCII_PRINTABLE_NO_SPACE.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const supabaseUrl = cleanEnvString(import.meta.env?.VITE_SUPABASE_URL);
const supabaseAnonKey = cleanEnvString(import.meta.env?.VITE_SUPABASE_ANON_KEY);

function detectConfigError(): string | null {
  if (!supabaseUrl || !supabaseAnonKey) return null;
  if (supabaseUrl.includes('YOUR_PROJECT_REF') || supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY')) {
    return null;
  }
  if (!isValidSupabaseUrl(supabaseUrl)) {
    return 'VITE_SUPABASE_URL is invalid or contains non-ASCII/unexpected characters.';
  }
  if (!isValidHeaderToken(supabaseAnonKey)) {
    return 'VITE_SUPABASE_ANON_KEY contains invalid or non-ISO-8859-1 characters (such as placeholder text, smart quotes, or hidden Unicode characters).';
  }
  return null;
}

const looksLikePlaceholder =
  !supabaseUrl ||
  !supabaseAnonKey ||
  supabaseUrl.includes('YOUR_PROJECT_REF') ||
  supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY');

export const supabaseConfigError = detectConfigError();
export const isSupabaseConfigured = !looksLikePlaceholder && supabaseConfigError === null;

function validateRequestHeaders(headers: HeadersInit | undefined): void {
  if (!headers) return;
  const checkPair = (key: string, val: string) => {
    if (!isIso88591(key) || !isIso88591(val)) {
      throw new Error(
        `Invalid HTTP header "${key}": contains non-ISO-8859-1 characters. Verify your Supabase configuration and reload.`,
      );
    }
  };

  if (headers instanceof Headers) {
    headers.forEach((val, key) => checkPair(key, val));
  } else if (Array.isArray(headers)) {
    for (const [key, val] of headers) {
      checkPair(String(key), String(val));
    }
  } else {
    for (const [key, val] of Object.entries(headers)) {
      if (val !== undefined) checkPair(key, String(val));
    }
  }
}

export const safeFetch: typeof fetch = (input, init) => {
  validateRequestHeaders(init?.headers);
  return window.fetch(input, init);
};

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
      global: {
        fetch: safeFetch,
      },
    })
  : null;

export function getSupabaseEdgeFunctionUrl(functionName: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/${functionName}`;
}

export function getSupabaseAnonKey(): string {
  return supabaseAnonKey;
}
