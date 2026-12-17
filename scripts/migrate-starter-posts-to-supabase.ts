import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { DEFAULT_POSTS } from '../server/defaultContent.ts';

function cleanEnv(raw?: string): string {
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

function toDeterministicPostUuid(rawId: string): string {
  const cleaned = String(rawId || '').trim();
  if (
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      cleaned
    )
  ) {
    return cleaned.toLowerCase();
  }
  const hash = crypto
    .createHash('sha256')
    .update(`zad-almuslim:post:${cleaned}`)
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(
    12,
    16
  )}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function postContentSignature(title: string, category: string, body: string): string {
  const bodyHash = crypto
    .createHash('sha256')
    .update(String(body || '').trim())
    .digest('hex');
  return `${String(title || '').trim()}::${String(category || '').trim()}::${bodyHash}`;
}

async function main() {
  const supabaseUrl = cleanEnv(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const serviceRoleKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'Missing required env vars: SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.'
    );
    process.exit(1);
  }

  const sb = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Read DEFAULT_POSTS + read-only data/content-store.json (never modifies server-store)
  const byId = new Map<
    string,
    {
      id: string;
      title: string;
      body: string;
      category: string;
      reference: string | null;
      is_published: boolean;
      created_at: string;
      updated_at: string;
    }
  >();
  const seenSignatures = new Set<string>();

  for (const p of DEFAULT_POSTS) {
    const title = String(p.title || '').trim();
    const category = String(p.category || '').trim();
    if (!title || !p.body) continue;
    const id = toDeterministicPostUuid(p.id);
    byId.set(id, {
      id,
      title,
      body: p.body,
      category,
      reference: p.reference ?? null,
      is_published: p.is_published !== false,
      created_at: p.created_at,
      updated_at: p.updated_at,
    });
    seenSignatures.add(postContentSignature(title, category, p.body));
  }

  const contentStorePath = path.resolve(process.cwd(), 'data', 'content-store.json');
  if (fs.existsSync(contentStorePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(contentStorePath, 'utf8')) as {
        posts?: Array<{
          id?: string;
          title?: string;
          body?: string;
          category?: string;
          reference?: string | null;
          is_published?: boolean;
          created_at?: string;
          updated_at?: string;
        }>;
      };
      for (const p of raw.posts || []) {
        const title = String(p.title || '').trim();
        const category = String(p.category || '').trim();
        if (!title || !p.body || !category) continue;
        const id = toDeterministicPostUuid(p.id || `${title}:${category}`);
        const sig = postContentSignature(title, category, p.body);
        if (!byId.has(id) && !seenSignatures.has(sig)) {
          const now = new Date().toISOString();
          byId.set(id, {
            id,
            title,
            body: p.body,
            category,
            reference: p.reference ?? null,
            is_published: p.is_published !== false,
            created_at: p.created_at || now,
            updated_at: p.updated_at || now,
          });
          seenSignatures.add(sig);
        }
      }
    } catch {
      console.warn('Warning: Could not parse data/content-store.json, continuing with DEFAULT_POSTS.');
    }
  }

  const sourcePosts = Array.from(byId.values());
  const { data: existingRows, error: readErr } = await sb
    .from('posts')
    .select('id, title, category, body');

  if (readErr) {
    console.error('Failed reading public.posts:', readErr.code, readErr.message);
    process.exit(1);
  }

  const existingIds = new Set(
    (existingRows || []).map((r) => String((r as { id?: string }).id || '').toLowerCase())
  );
  const existingSignatures = new Set(
    (existingRows || []).map((r) => {
      const item = r as { title?: string; category?: string; body?: string };
      return postContentSignature(
        String(item.title || ''),
        String(item.category || ''),
        String(item.body || '')
      );
    })
  );

  const pendingRows = sourcePosts.filter((p) => {
    const idMatch = existingIds.has(p.id.toLowerCase());
    const exactDuplicate = existingSignatures.has(
      postContentSignature(p.title, p.category, p.body)
    );
    return !idMatch && !exactDuplicate;
  });

  let inserted = 0;
  for (let i = 0; i < pendingRows.length; i += 40) {
    const chunk = pendingRows.slice(i, i + 40);
    const { error } = await sb
      .from('posts')
      .upsert(chunk, { onConflict: 'id', ignoreDuplicates: true });
    if (error) {
      console.error('Failed inserting batch at index', i, error.code, error.message);
      process.exit(1);
    }
    inserted += chunk.length;
  }

  const [{ count: totalPosts }, { count: publishedPosts }] = await Promise.all([
    sb.from('posts').select('*', { count: 'exact', head: true }),
    sb
      .from('posts')
      .select('*', { count: 'exact', head: true })
      .eq('is_published', true),
  ]);

  console.log({
    ok: true,
    sourceTotal: sourcePosts.length,
    inserted,
    skippedExisting: sourcePosts.length - pendingRows.length,
    total_posts: totalPosts ?? 0,
    published_posts: publishedPosts ?? 0,
  });
}

main().catch((err) => {
  console.error('Unexpected migration error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
