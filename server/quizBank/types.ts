export type QuizCategory =
  | 'القرآن الكريم وعلومه'
  | 'تفسير القرآن ومعاني الآيات'
  | 'الحديث النبوي'
  | 'السيرة النبوية'
  | 'الصحابة والتابعون'
  | 'العقيدة والتوحيد'
  | 'الفقه وأحكام العبادات'
  | 'الأنبياء والقصص القرآني'
  | 'الأخلاق والآداب الإسلامية'
  | 'التاريخ الإسلامي والمعلومات الدينية العامة';

export type QuizDifficulty = 'سهل' | 'متوسط' | 'متقدم';

export const QUIZ_CATEGORIES: QuizCategory[] = [
  'القرآن الكريم وعلومه',
  'تفسير القرآن ومعاني الآيات',
  'الحديث النبوي',
  'السيرة النبوية',
  'الصحابة والتابعون',
  'العقيدة والتوحيد',
  'الفقه وأحكام العبادات',
  'الأنبياء والقصص القرآني',
  'الأخلاق والآداب الإسلامية',
  'التاريخ الإسلامي والمعلومات الدينية العامة',
];

export interface RawQuizQuestionInput {
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  wrongOptionsNote: string;
  reference: string;
  difficulty: QuizDifficulty;
}

export interface SeedQuizQuestion extends RawQuizQuestionInput {
  seedKey: string;
  category: QuizCategory;
}

export function buildCategorySeedQuestions(
  prefix: string,
  category: QuizCategory,
  items: RawQuizQuestionInput[]
): SeedQuizQuestion[] {
  return items.map((item, idx) => ({
    ...item,
    seedKey: `${prefix}_${String(idx + 1).padStart(3, '0')}`,
    category,
  }));
}
