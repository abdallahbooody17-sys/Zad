import type { Post, QuranReadingProgress } from '../types';

export interface LastPostReadingProgress {
  postId: string;
  title: string;
  category: string;
  pageIndex: number;
  totalPages: number;
  pageHeading: string | null;
  updatedAt: string;
}

function postProgressStorageKey(userKey: string): string {
  return `zad_last_post_read_${userKey || 'guest'}`;
}

export function getLastPostReading(
  userKey: string
): LastPostReadingProgress | null {
  try {
    const raw = localStorage.getItem(postProgressStorageKey(userKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastPostReadingProgress>;
    if (!parsed || typeof parsed.postId !== 'string' || !parsed.title) {
      return null;
    }
    return {
      postId: parsed.postId,
      title: parsed.title,
      category: parsed.category || 'المكتبة',
      pageIndex: Math.max(0, Number(parsed.pageIndex) || 0),
      totalPages: Math.max(1, Number(parsed.totalPages) || 1),
      pageHeading: parsed.pageHeading || null,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveLastPostReading(
  userKey: string,
  post: Post,
  pageIndex: number,
  totalPages: number,
  pageHeading: string | null
): LastPostReadingProgress {
  const entry: LastPostReadingProgress = {
    postId: post.id,
    title: post.title,
    category: post.category,
    pageIndex: Math.max(0, pageIndex),
    totalPages: Math.max(1, totalPages),
    pageHeading,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(postProgressStorageKey(userKey), JSON.stringify(entry));
    if (totalPages > 1) {
      localStorage.setItem(`zad_story_page_${post.id}`, String(entry.pageIndex));
    }
  } catch {
    // Ignore storage quota errors
  }
  return entry;
}

export function getLastQuranReading(
  userKey: string
): QuranReadingProgress | null {
  try {
    const raw = localStorage.getItem(`zad_quran_state_${userKey || 'guest'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { progress?: QuranReadingProgress | null };
    if (!parsed?.progress || !parsed.progress.page_number) return null;
    return parsed.progress;
  } catch {
    return null;
  }
}
