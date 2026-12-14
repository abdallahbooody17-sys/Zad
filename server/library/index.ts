import type { StoredPost } from '../app.ts';
import { CURATED_DUAS_50 } from './duas50.ts';
import { CURATED_HADITH_100 } from './hadith100.ts';
import { CURATED_ISTIGHFAR_50 } from './istighfar50.ts';
import { CURATED_QURAN_STORIES_50 } from './quranStories50.ts';
import { CURATED_REFLECTIONS_20 } from './reflections20.ts';

export {
  CURATED_DUAS_50,
  CURATED_ISTIGHFAR_50,
  CURATED_HADITH_100,
  CURATED_REFLECTIONS_20,
  CURATED_QURAN_STORIES_50,
};

export const CURATED_LIBRARY_EXPANSION: StoredPost[] = [
  ...CURATED_DUAS_50,
  ...CURATED_ISTIGHFAR_50,
  ...CURATED_HADITH_100,
  ...CURATED_REFLECTIONS_20,
  ...CURATED_QURAN_STORIES_50,
];
