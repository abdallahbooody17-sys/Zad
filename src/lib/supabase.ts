import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function normalizeSupabaseUrl(raw?: string): string | null {
  if (!raw) return null;
  let trimmed = raw.trim();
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
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.length > 10 &&
    !trimmed.includes('YOUR_SUPABASE_ANON_KEY') &&
    !trimmed.includes('MY_')
  );
}

const rawUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const rawKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseUrl = normalizeSupabaseUrl(rawUrl);
export const isSupabaseConfigured =
  Boolean(supabaseUrl) && isValidAnonKey(rawKey);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, rawKey!.trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: 'zad-almuslim-supabase-auth',
        storage: typeof window !== 'undefined' ? window.localStorage : undefined,
      },
    })
  : null;
