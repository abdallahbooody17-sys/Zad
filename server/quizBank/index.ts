import { CAT01_QURAN_QUESTIONS } from './cat01_quran.ts';
import { CAT02_TAFSIR_QUESTIONS } from './cat02_tafsir.ts';
import { CAT03_HADITH_QUESTIONS } from './cat03_hadith.ts';
import { CAT04_SEERAH_QUESTIONS } from './cat04_seerah.ts';
import { CAT05_SAHABA_QUESTIONS } from './cat05_sahaba.ts';
import { CAT06_AQEEDAH_QUESTIONS } from './cat06_aqeedah.ts';
import { CAT07_FIQH_QUESTIONS } from './cat07_fiqh.ts';
import { CAT08_PROPHETS_QUESTIONS } from './cat08_prophets.ts';
import { CAT09_AKHLAQ_QUESTIONS } from './cat09_akhlaq.ts';
import { CAT10_HISTORY_QUESTIONS } from './cat10_history.ts';
import { QUIZ_CATEGORIES, type QuizCategory, type QuizDifficulty, type SeedQuizQuestion } from './types.ts';

export { QUIZ_CATEGORIES, type QuizCategory, type QuizDifficulty, type SeedQuizQuestion };

export const ALL_QUIZ_QUESTIONS: SeedQuizQuestion[] = [
  ...CAT01_QURAN_QUESTIONS,
  ...CAT02_TAFSIR_QUESTIONS,
  ...CAT03_HADITH_QUESTIONS,
  ...CAT04_SEERAH_QUESTIONS,
  ...CAT05_SAHABA_QUESTIONS,
  ...CAT06_AQEEDAH_QUESTIONS,
  ...CAT07_FIQH_QUESTIONS,
  ...CAT08_PROPHETS_QUESTIONS,
  ...CAT09_AKHLAQ_QUESTIONS,
  ...CAT10_HISTORY_QUESTIONS,
];
