import type { ContentCategory, StoredPost } from '../app.ts';

const NOW_ISO = new Date().toISOString();

export function daysAgoIso(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86400000).toISOString();
}

export interface LibraryEntryInput {
  id: string;
  title: string;
  body: string;
  category: ContentCategory;
  reference: string;
  daysAgo?: number;
}

export function makeLibraryPost(
  input: LibraryEntryInput,
  defaultDaysAgo: number
): StoredPost {
  return {
    id: input.id,
    title: input.title.trim(),
    body: input.body.trim(),
    category: input.category,
    reference: input.reference.trim(),
    is_published: true,
    created_at: daysAgoIso(input.daysAgo ?? defaultDaysAgo),
    updated_at: NOW_ISO,
  };
}
