import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function cleanClientEnv(raw?: string): string {
  if (!raw) return '';
  let trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function normalizeSupabaseUrl(raw?: string): string | null {
  let trimmed = cleanClientEnv(raw);
  if (
    !trimmed ||
    trimmed.includes('YOUR_PROJECT') ||
    trimmed.includes('MY_')
  ) {
    return null;
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.hostname === 'supabase.com' ||
      parsed.hostname === 'app.supabase.com'
    ) {
      const match = parsed.pathname.match(
        /\/(?:dashboard\/)?project\/([a-z0-9]{10,30})/i
      );
      if (match) {
        return `https://${match[1]}.supabase.co`;
      }
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isValidAnonKey(value?: string): boolean {
  const trimmed = cleanClientEnv(value);
  return (
    trimmed.length > 10 &&
    !trimmed.includes('YOUR_SUPABASE_ANON_KEY') &&
    !trimmed.includes('MY_')
  );
}

const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const cleanedAnonKey = cleanClientEnv(rawKey);

export const supabaseUrl = normalizeSupabaseUrl(rawUrl);
export const isSupabaseConfigured =
  Boolean(supabaseUrl) && isValidAnonKey(rawKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, cleanedAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'zad-almuslim-supabase-auth',
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      },
    })
  : null;
