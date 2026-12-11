import type { StoredPost } from '../app.ts';

const NOW_ISO = new Date().toISOString();

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabicDigits(num: number): string {
  return String(num).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

export function daysAgoIso(daysAgo: number): string {
  return new Date(Date.now() - daysAgo * 86400000).toISOString();
}

export type ProphetPageTuple = readonly [heading: string, content: string];

export interface ProphetBookInput {
  id: string;
  title: string;
  reference: string;
  daysAgo: number;
  pages: readonly ProphetPageTuple[];
}

export function buildProphetStory(input: ProphetBookInput): StoredPost {
  if (input.pages.length !== 50) {
    throw new Error(
      `Expected 50 pages for ${input.id}, got ${input.pages.length}`
    );
  }

  const body = input.pages
    .map(([heading, content], index) => {
      const pageNum = toArabicDigits(index + 1);
      return `=== الصفحة ${pageNum}: ${heading.trim()} ===\n${content.trim()}`;
    })
    .join('\n\n');

  return {
    id: input.id,
    title: input.title,
    body,
    category: 'قصص الأنبياء',
    reference: input.reference,
    is_published: true,
    created_at: daysAgoIso(input.daysAgo),
    updated_at: NOW_ISO,
  };
}
