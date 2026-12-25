export type UserRole = 'admin' | 'member' | 'guest';

export type Profile = {
  id: string;
  email: string;
  phone?: string | null;
  full_name: string | null;
  avatar_url?: string | null;
  role: UserRole;
  country_code?: string | null;
  timezone?: string | null;
  created_at?: string;
};

export type ContentCategory =
  | 'أدعية'
  | 'أذكار'
  | 'استغفار'
  | 'آيات قرآنية'
  | 'أحاديث'
  | 'قصص الأنبياء'
  | 'قصص القرآن والعبر'
  | 'خواطر إيمانية';

export type Post = {
  id: string;
  title: string;
  body: string;
  category: ContentCategory | string;
  reference?: string | null;
  is_published: boolean;
  created_at: string;
  updated_at?: string;
  isSample?: boolean;
};

export type Notice = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  isSample?: boolean;
};

export const CONTENT_CATEGORIES: ContentCategory[] = [
  'أدعية',
  'أذكار',
  'استغفار',
  'آيات قرآنية',
  'أحاديث',
  'قصص الأنبياء',
  'قصص القرآن والعبر',
  'خواطر إيمانية',
];

export const CATEGORIES: Array<'الكل' | ContentCategory> = [
  'الكل',
  ...CONTENT_CATEGORIES,
];

export type AppTab =
  | 'الرئيسية'
  | 'القرآن'
  | 'اختبر دينك'
  | 'التذكيرات الإسلامية'
  | 'المكتبة'
  | 'المفضلة'
  | 'الإشعارات'
  | 'حسابي'
  | 'لوحة الإدارة';

export type DailyReminderType =
  | 'adhkar_morning_evening'
  | 'adhkar_evening'
  | 'quran_verse'
  | 'worship_daily'
  | 'sahih_hadith'
  | 'salawat'
  | 'istighfar'
  | 'prayers_fajr';

export const DAILY_REMINDER_TYPES: Array<{
  key: DailyReminderType;
  label: string;
  description: string;
}> = [
  {
    key: 'adhkar_morning_evening',
    label: 'أذكار الصباح',
    description: 'تذكير يومي بأذكار الصباح للتحصين والبركة',
  },
  {
    key: 'adhkar_evening',
    label: 'أذكار المساء',
    description: 'تذكير يومي بأذكار المساء للسكينة والحفظ',
  },
  {
    key: 'quran_verse',
    label: 'تذكير بقراءة القرآن',
    description: 'آية يومية وتذكير بقراءة وردك من القرآن الكريم',
  },
  {
    key: 'worship_daily',
    label: 'تذكير يومي بالعبادات',
    description: 'تذكير يومي بالطاعات والسنن والذكر',
  },
  {
    key: 'sahih_hadith',
    label: 'حديث نبوي صحيح',
    description: 'حديث شريف صحيح يضيء يومك',
  },
  {
    key: 'salawat',
    label: 'الصلاة على النبي ﷺ',
    description: 'تذكير بالإكثار من الصلاة على النبي ﷺ',
  },
  {
    key: 'istighfar',
    label: 'الاستغفار',
    description: 'تذكير بالاستغفار والتوبة والإنابة',
  },
  {
    key: 'prayers_fajr',
    label: 'تذكير بمواقيت الصلاة',
    description: 'تنبيه للمحافظة على صلاة الفجر والصلوات الخمس حسب منطقتك',
  },
];

export interface PushPreferences {
  dailyReminders: boolean;
  adhkar: boolean;
  quranAndHadith: boolean;
  salawatAndIstighfar: boolean;
  prayers: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  dailyReminders: true,
  adhkar: true,
  quranAndHadith: true,
  salawatAndIstighfar: true,
  prayers: true,
};

export interface DailyReminder {
  id: string;
  reminder_key: DailyReminderType;
  reminder_type: string;
  title: string;
  message: string;
  target_url: string;
  send_time: string;
  timezone: string;
  is_enabled: boolean;
  last_sent_date: string | null;
  updated_at?: string;
}

export interface PushLogEntry {
  id: string;
  title: string;
  body: string;
  image_url?: string | null;
  target_url: string;
  reminder_type: string;
  total_subscribers: number;
  sent_count: number;
  failed_count: number;
  status: string;
  error_summary?: string | null;
  created_at: string;
}

export interface ScheduledPushNotification {
  id: string;
  title: string;
  body: string;
  image_url: string | null;
  target_url: string;
  scheduled_for: string;
  timezone: string;
  also_save_in_app: boolean;
  status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
  error_message?: string | null;
  sent_log_id?: string | null;
  sent_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PushOverviewResponse {
  vapidConfigured: boolean;
  subscribersCount: number;
  activeSubscribersCount: number;
  logs: PushLogEntry[];
  reminders: DailyReminder[];
  scheduledNotifications?: ScheduledPushNotification[];
  source: 'supabase' | 'server-store';
}

// ============================================================================
// أنواع وثوابت قسم القرآن الكريم
// ============================================================================

export type QuranRevelationType = 'Meccan' | 'Medinan';

export interface QuranSurahMeta {
  number: number;
  name: string;
  englishName: string;
  englishNameTranslation: string;
  numberOfAyahs: number;
  revelationType: QuranRevelationType;
}

export interface QuranAyah {
  number: number; // Global ayah number 1..6236
  numberInSurah: number;
  text: string;
  juz: number;
  manzil: number;
  page: number;
  ruku: number;
  hizbQuarter: number;
  sajda: boolean | { id: number; recommended: boolean; obligatory: boolean };
  surahNumber: number;
  surahName: string;
  surahEnglishName?: string;
  revelationType?: QuranRevelationType;
  translationText?: string;
}

export interface QuranJuzRef {
  number: number;
  name: string;
  surah: number;
  ayah: number;
}

export interface QuranHizbQuarterRef {
  number: number; // 1..240
  hizb: number; // 1..60
  quarterIndex: number; // 1..4
  surah: number;
  ayah: number;
}

export interface QuranMetaPayload {
  surahs: QuranSurahMeta[];
  juzs: QuranJuzRef[];
  hizbQuarters: QuranHizbQuarterRef[];
  totalPages: number;
  totalAyahs: number;
}

export type QuranReaderMode = 'surah' | 'page' | 'juz' | 'hizbQuarter';
export type QuranReadingTheme = 'obsidian' | 'emerald-night' | 'warm-sepia';
export type QuranViewMode = 'mushaf' | 'ayah';

export type TafsirEditionId =
  | 'muyassar'
  | 'saadi'
  | 'ibn-kathir'
  | 'tabari'
  | 'qurtubi';

export const TAFSIR_EDITIONS: Array<{
  id: TafsirEditionId;
  name: string;
  shortName: string;
  author: string;
  description: string;
}> = [
  {
    id: 'muyassar',
    name: 'التفسير الميسر',
    shortName: 'الميسر (مختصر)',
    author: 'نخبة من العلماء — مجمع الملك فهد لطباعة المصحف الشريف',
    description: 'تفسير مختصر واضح للمعاني بلغة ميسرة.',
  },
  {
    id: 'saadi',
    name: 'تيسير الكريم الرحمن (تفسير السعدي)',
    shortName: 'السعدي',
    author: 'الشيخ عبد الرحمن بن ناصر السعدي',
    description: 'تفسير تربوي واضح العبارة غني بالفوائد الإيمانية.',
  },
  {
    id: 'ibn-kathir',
    name: 'تفسير القرآن العظيم (ابن كثير)',
    shortName: 'ابن كثير',
    author: 'الإمام الحافظ عماد الدين إسماعيل بن كثير',
    description: 'من أشهر كتب التفسير بالمأثور بالقرآن والسنة وأقوال السلف.',
  },
  {
    id: 'tabari',
    name: 'جامع البيان في تأويل القرآن (الطبري)',
    shortName: 'الطبري',
    author: 'الإمام أبو جعفر محمد بن جرير الطبري',
    description: 'شيخ المفسرين وأصل كتب التفسير بالمأثور واللغة.',
  },
  {
    id: 'qurtubi',
    name: 'الجامع لأحكام القرآن (القرطبي)',
    shortName: 'القرطبي',
    author: 'الإمام شمس الدين أبو عبد الله القرطبي',
    description: 'تفسير جامع للأحكام الفقهية واللغوية والمعاني.',
  },
];

export interface QuranReciter {
  id: string;
  name: string;
  style: string;
  bitrate: 64 | 128 | 192;
}

export const QURAN_RECITERS: QuranReciter[] = [
  {
    id: 'ar.alafasy',
    name: 'مشاري راشد العفاسي',
    style: 'مرتل',
    bitrate: 128,
  },
  {
    id: 'ar.abdulbasitmurattal',
    name: 'عبد الباسط عبد الصمد',
    style: 'مرتل',
    bitrate: 192,
  },
  {
    id: 'ar.husary',
    name: 'محمود خليل الحصري',
    style: 'مرتل',
    bitrate: 128,
  },
  {
    id: 'ar.minshawi',
    name: 'محمد صديق المنشاوي',
    style: 'مرتل',
    bitrate: 128,
  },
  {
    id: 'ar.mahermuaiqly',
    name: 'ماهر المعيقلي',
    style: 'مرتل',
    bitrate: 128,
  },
  {
    id: 'ar.abdurrahmaansudais',
    name: 'عبدالرحمن السديس',
    style: 'مرتل',
    bitrate: 192,
  },
  {
    id: 'ar.shaatree',
    name: 'أبو بكر الشاطري',
    style: 'مرتل',
    bitrate: 128,
  },
];

export interface QuranReadingProgress {
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  hizb_quarter: number;
  ayah_text_preview?: string | null;
  updated_at?: string;
}

export interface QuranBookmark {
  id: string;
  title?: string | null;
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  ayah_text: string;
  note?: string | null;
  created_at: string;
}

export interface QuranFavorite {
  id: string;
  surah_number: number;
  surah_name: string;
  ayah_number: number;
  page_number: number;
  juz_number: number;
  ayah_text: string;
  created_at: string;
}

export interface QuranUserSettings {
  font_size: number;
  reading_theme: QuranReadingTheme;
  view_mode: QuranViewMode;
  show_translation: boolean;
  preferred_tafsir: TafsirEditionId;
  preferred_reciter: string;
}

export const DEFAULT_QURAN_SETTINGS: QuranUserSettings = {
  font_size: 22,
  reading_theme: 'obsidian',
  view_mode: 'mushaf',
  show_translation: false,
  preferred_tafsir: 'muyassar',
  preferred_reciter: 'ar.alafasy',
};

export interface QuranSearchMatch {
  number: number;
  numberInSurah: number;
  text: string;
  surahNumber: number;
  surahName: string;
  revelationType?: QuranRevelationType;
  page?: number;
}

export const JUZ_NAMES: string[] = [
  'الم',
  'سيقول',
  'تلك الرسل',
  'لن تنالوا',
  'والمحصنات',
  'لا يحب الله',
  'وإذا سمعوا',
  'ولو أننا',
  'قال الملأ',
  'واعلموا',
  'يعتذرون',
  'وما من دابة',
  'وما أبرئ',
  'ربما',
  'سبحان الذي',
  'قال ألم',
  'اقترب للناس',
  'قد أفلح',
  'وقال الذين',
  'أمن خلق',
  'اتل ما أوحي',
  'ومن يقنت',
  'وما لي',
  'فمن أظلم',
  'إليه يرد',
  'حم',
  'قال فما خطبكم',
  'قد سمع الله',
  'تبارك الذي',
  'عمّ',
];

// ============================================================================
// أنواع وثوابت مواقيت الصلاة والتاريخ الهجري والميلادي
// ============================================================================

export type PrayerNameKey =
  | 'Fajr'
  | 'Sunrise'
  | 'Dhuhr'
  | 'Asr'
  | 'Maghrib'
  | 'Isha';

export interface PrayerTimesPayload {
  isoDate: string;
  timezone: string;
  latitude: number;
  longitude: number;
  cityName: string;
  method: number;
  methodNameAr: string;
  hijriOffset: number;
  hijri: {
    day: string;
    monthNumber: number;
    monthAr: string;
    year: string;
    weekdayAr: string;
  };
  gregorian: {
    day: number;
    monthName: string;
    year: number;
    weekdayAr: string;
    formatted: string;
  };
  timings: Record<PrayerNameKey, string>;
  tomorrowFajr: string;
  updatedAt: string;
}

export interface EgyptCityItem {
  key: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
  timezone: string;
}

export interface SavedPrayerLocation {
  mode: 'city' | 'gps';
  cityKey?: string;
  cityName: string;
  lat: number;
  lon: number;
}

// ============================================================================
// أنواع نظام النقاط ودعوة الأصدقاء
// ============================================================================

export interface PointTransaction {
  id: string;
  action_key: string;
  label: string;
  points: number;
  created_at: string;
}

export interface LeaderboardEntry {
  rank: number;
  display_name: string;
  avatar_url: string | null;
  points: number;
  badge_title: string;
  is_me?: boolean;
}

export interface GamificationSummary {
  points: number;
  badge_title: string;
  next_badge_title: string | null;
  points_to_next_badge: number;
  progress_percent: number;
  goal_target: number;
  goal_progress_percent: number;
  points_to_goal: number;
  goal_reached: boolean;
  goal_5000_reached_at?: string | null;
  last_achievement_label?: string | null;
  last_achievement_at?: string | null;
  referral_code: string;
  referred_by: string | null;
  referrals_count: number;
  streak_days: number;
  can_claim_daily_checkin: boolean;
  push_bonus_awarded: boolean;
  transactions: PointTransaction[];
  leaderboard: LeaderboardEntry[];
  source: 'supabase' | 'server-store';
}

// ============================================================================
// أنواع وثوابت قسم «اختبر دينك» (1000 سؤال + تحدي 25 سؤال يومياً)
// ============================================================================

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

export interface ClientQuizQuestion {
  id: string;
  order: number;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  question: string;
  options: [string, string, string, string];
  answered: boolean;
  selectedIndex?: 0 | 1 | 2 | 3;
  isCorrect?: boolean;
  pointsAwarded?: number;
  answeredAt?: string;
  correctIndex?: 0 | 1 | 2 | 3;
  explanation?: string;
  wrongOptionsNote?: string | null;
  reference?: string;
}

export interface ClientDailyQuizState {
  dayDate: string;
  timezone: 'Africa/Cairo';
  dailyTarget: number;
  status: 'not_started' | 'in_progress' | 'completed';
  statusArabic: 'لم تبدأ' | 'مستمر' | 'اكتمل تحدي اليوم';
  answeredCount: number;
  correctCount: number;
  wrongCount: number;
  todayPointsEarned: number;
  currentQuestionIndex: number;
  completedAt: string | null;
  completionMessage: string | null;
  questions: ClientQuizQuestion[];
  stats: {
    totalAnsweredEver: number;
    totalCorrectEver: number;
    totalBankActive: number;
  };
  source: 'supabase' | 'server-store';
}

export interface QuizAnswerResponse {
  ok: boolean;
  alreadyAnswered: boolean;
  isCorrect: boolean;
  pointsAwarded: number;
  feedbackTitle: string;
  correctIndex: 0 | 1 | 2 | 3;
  explanation: string;
  wrongOptionsNote: string | null;
  reference: string;
  dailyCompleted: boolean;
  goalJustReached: boolean;
  daily: ClientDailyQuizState;
  summary: GamificationSummary;
}

export interface AdminQuizQuestion {
  id: string;
  seed_key: string | null;
  category: QuizCategory;
  difficulty: QuizDifficulty;
  question: string;
  options: [string, string, string, string];
  correct_index: 0 | 1 | 2 | 3;
  explanation: string;
  wrong_options_note: string | null;
  reference: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminQuizAnalytics {
  totalQuestions: number;
  activeQuestions: number;
  disabledQuestions: number;
  totalParticipants: number;
  totalAnswersEver: number;
  totalCorrectEver: number;
  accuracyPercent: number;
  todayCompletions: number;
  todayActiveUsers: number;
  goal5000Achievers: number;
  byCategory: Record<string, { total: number; active: number }>;
  recentParticipants: Array<{
    userId: string;
    displayName: string;
    totalPoints: number;
    answeredToday: number;
    correctToday: number;
    status: string;
  }>;
  source: 'supabase' | 'server-store';
}

export interface AdminUserTableDiagnostic {
  ok: boolean;
  count: number;
  error: string | null;
}

export interface AdminSupabaseDiagnostics {
  supabaseUrlConfigured: boolean;
  supabaseAnonKeyConfigured: boolean;
  supabaseServiceRoleConfigured: boolean;
  supabaseHost: string | null;
  authConnected: boolean;
  authError: string | null;
  tables: Record<string, AdminUserTableDiagnostic>;
  checkedAt: string;
}

export interface AdminRegisteredUser {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  avatarUrl: string | null;
  role: 'admin' | 'member';
  createdAt: string;
  lastSignInAt: string | null;
  points: number;
  badgeTitle: string;
  streakDays: number;
  referralsCount: number;
  referralCode: string | null;
  referredBy: string | null;
  lastAchievementLabel: string | null;
  quizTodayAnswered: number;
  quizTodayCorrect: number;
  quizTodayStatus: 'not_started' | 'in_progress' | 'completed';
  quizTotalAnswered: number;
  quizTotalCorrect: number;
  pushSubscriptionsCount: number;
}

export interface AdminUsersResponse {
  source: 'supabase' | 'not-configured';
  users: AdminRegisteredUser[];
  totalCount: number;
  diagnostics: AdminSupabaseDiagnostics;
}

export interface AdminGuestEntry {
  guestId: string;
  displayName: string;
  countryCode: string | null;
  timezone: string | null;
  points: number;
  firstSeenAt: string;
  lastSeenAt: string;
  isActive: boolean;
  convertedUserId: string | null;
  convertedAt: string | null;
}

export interface AdminGuestsResponse {
  source: 'supabase' | 'server-store' | 'table-missing';
  guests: AdminGuestEntry[];
  totalCount: number;
  activeCount: number;
  convertedCount: number;
  error?: string | null;
}

// ============================================================================
// أنواع وثوابت نظام «التذكيرات الإسلامية التلقائية» المستقل
// ============================================================================

export type IslamicReminderCategory =
  | 'morning_adhkar'
  | 'evening_adhkar'
  | 'daily_quran'
  | 'salawat'
  | 'istighfar'
  | 'five_prayers';

export type IslamicPrayerSlotKey = 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';

export interface IslamicReminderPreferences {
  user_id: string;
  master_enabled: boolean;
  timezone: string;
  city_key: string | null;
  city_name: string;
  latitude: number;
  longitude: number;
  calculation_method: number;

  morning_adhkar_enabled: boolean;
  morning_adhkar_time: string;

  evening_adhkar_enabled: boolean;
  evening_adhkar_time: string;

  daily_quran_enabled: boolean;
  daily_quran_time: string;

  salawat_enabled: boolean;
  salawat_interval_hours: number;
  salawat_start_time: string;

  istighfar_enabled: boolean;
  istighfar_interval_hours: number;
  istighfar_start_time: string;

  prayers_enabled: boolean;
  fajr_enabled: boolean;
  dhuhr_enabled: boolean;
  asr_enabled: boolean;
  maghrib_enabled: boolean;
  isha_enabled: boolean;

  created_at?: string;
  updated_at?: string;
}

export interface IslamicCalculatedPrayerTimes {
  localDate: string;
  timezone: string;
  calculationMethod: number;
  methodNameAr: string;
  cityName: string;
  fajr: string;
  dhuhr: string;
  asr: string;
  maghrib: string;
  isha: string;
  fromCache?: boolean;
}

export interface IslamicReminderJobView {
  id: string;
  dedupe_key: string;
  reminder_type: IslamicReminderCategory;
  slot_key: string;
  local_date: string;
  timezone: string;
  scheduled_hhmm: string;
  scheduled_at_utc: string;
  title: string;
  body: string;
  target_url: string;
  status: 'pending' | 'processing' | 'sent' | 'skipped' | 'failed';
  sent_at?: string | null;
}

export interface IslamicReminderLogView {
  id: string;
  dedupe_key: string;
  reminder_type: IslamicReminderCategory | 'test';
  slot_key: string;
  local_date: string;
  timezone: string;
  scheduled_hhmm: string;
  title: string;
  body: string;
  devices_targeted: number;
  devices_sent: number;
  devices_failed: number;
  expired_cleaned: number;
  status: 'sent' | 'partial' | 'no_devices' | 'skipped' | 'failed';
  error_message?: string | null;
  sent_at: string;
}

export interface IslamicReminderStateResponse {
  preferences: IslamicReminderPreferences;
  prayerTimes: IslamicCalculatedPrayerTimes | null;
  todayJobs: IslamicReminderJobView[];
  recentLogs: IslamicReminderLogView[];
  activeDevicesCount: number;
  localClock: {
    localDate: string;
    hhmm: string;
  };
  source: 'supabase' | 'server-store';
}

export const ISLAMIC_CALCULATION_METHOD_OPTIONS: Array<{
  id: number;
  nameAr: string;
}> = [
  { id: 5, nameAr: 'الهيئة المصرية العامة للمساحة' },
  { id: 4, nameAr: 'جامعة أم القرى — مكة المكرمة' },
  { id: 3, nameAr: 'رابطة العالم الإسلامي' },
  { id: 2, nameAr: 'الجمعية الإسلامية لأمريكا الشمالية (ISNA)' },
  { id: 1, nameAr: 'جامعة العلوم الإسلامية — كراتشي' },
  { id: 8, nameAr: 'منطقة الخليج' },
  { id: 9, nameAr: 'دولة الكويت' },
  { id: 10, nameAr: 'دولة قطر' },
  { id: 11, nameAr: 'سنغافورة (MUIS)' },
  { id: 12, nameAr: 'فرنسا (UOIF)' },
  { id: 13, nameAr: 'تركيا (ديانت)' },
];

export const ISLAMIC_TIMEZONE_OPTIONS: Array<{
  value: string;
  labelAr: string;
}> = [
  { value: 'Africa/Cairo', labelAr: 'القاهرة / مصر (Africa/Cairo)' },
  { value: 'Asia/Riyadh', labelAr: 'مكة والرياض / السعودية (Asia/Riyadh)' },
  { value: 'Asia/Dubai', labelAr: 'دبي وأبوظبي / الإمارات (Asia/Dubai)' },
  { value: 'Asia/Kuwait', labelAr: 'الكويت (Asia/Kuwait)' },
  { value: 'Asia/Qatar', labelAr: 'الدوحة / قطر (Asia/Qatar)' },
  { value: 'Asia/Amman', labelAr: 'عمّان / الأردن (Asia/Amman)' },
  { value: 'Asia/Baghdad', labelAr: 'بغداد / العراق (Asia/Baghdad)' },
  { value: 'Africa/Casablanca', labelAr: 'الرباط / المغرب (Africa/Casablanca)' },
  { value: 'Africa/Algiers', labelAr: 'الجزائر (Africa/Algiers)' },
  { value: 'Africa/Tunis', labelAr: 'تونس (Africa/Tunis)' },
  { value: 'Europe/London', labelAr: 'لندن / بريطانيا (Europe/London)' },
  { value: 'Europe/Paris', labelAr: 'باريس / أوروبا (Europe/Paris)' },
  { value: 'Europe/Istanbul', labelAr: 'إسطنبول / تركيا (Europe/Istanbul)' },
  { value: 'America/New_York', labelAr: 'نيويورك / أمريكا (America/New_York)' },
];

export type OnboardingSectionKey =
  | 'quran'
  | 'quiz'
  | 'library'
  | 'islamic_reminders'
  | 'notifications'
  | 'favorites'
  | 'account';

export const ONBOARDING_SECTION_KEYS: OnboardingSectionKey[] = [
  'quran',
  'quiz',
  'library',
  'islamic_reminders',
  'notifications',
  'favorites',
  'account',
];

export interface UserOnboardingState {
  version: number;
  mainTourCompleted: boolean;
  mainTourCompletedAt: string | null;
  seenSections: Partial<Record<OnboardingSectionKey, string>>;
  updatedAt: string | null;
}

export interface SeedPostsResult {
  ok: boolean;
  source?: 'supabase' | 'server-store';
  inserted: number;
  skippedExisting: number;
  totalInDatabase: number;
  error?: string;
}


