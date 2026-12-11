export interface StoryPageItem {
  pageNumber: number;
  heading: string | null;
  text: string;
}

/**
 * Splits a long story or post into structured pages.
 * Markers format: `=== Page Title ===` on its own line.
 */
export function splitPostIntoPages(body: string): StoryPageItem[] {
  const normalized = (body || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [{ pageNumber: 1, heading: null, text: '' }];
  }

  const markerRegex = /(?:^|\n)===\s*([^\n]+?)\s*===\s*(?:\n|$)/g;
  const matches = [...normalized.matchAll(markerRegex)];

  if (matches.length === 0) {
    return [{ pageNumber: 1, heading: null, text: normalized }];
  }

  const pages: StoryPageItem[] = [];
  const prefixText = normalized.slice(0, matches[0].index ?? 0).trim();
  if (prefixText) {
    pages.push({
      pageNumber: 1,
      heading: 'مقدمة القصة',
      text: prefixText,
    });
  }

  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const heading = (match[1] || '').trim() || null;
    const startIdx = (match.index ?? 0) + match[0].length;
    const endIdx =
      i + 1 < matches.length ? matches[i + 1].index ?? normalized.length : normalized.length;
    const chunkText = normalized.slice(startIdx, endIdx).trim();
    if (chunkText) {
      pages.push({
        pageNumber: pages.length + 1,
        heading,
        text: chunkText,
      });
    }
  }

  return pages.length > 0
    ? pages
    : [{ pageNumber: 1, heading: null, text: normalized }];
}

/**
 * Produces a clean plain-text preview for card excerpts without showing `=== ... ===` markers.
 */
export function getStoryPlainPreview(body: string): string {
  return (body || '')
    .replace(/(?:^|\n)===\s*([^\n]+?)\s*===\s*(?:\n|$)/g, '\n')
    .replace(/\n{2,}/g, ' ')
    .trim();
}
