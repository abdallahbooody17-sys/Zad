export type UserRole = 'admin' | 'member';

export type Profile = {
  id: string;
  email: string;
  phone?: string | null;
  full_name: string | null;
  role: UserRole;
  created_at?: string;
};

export type ContentCategory =
  | 'أدعية'
  | 'أذكار'
  | 'آيات قرآنية'
  | 'أحاديث'
  | 'قصص الأنبياء'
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
  'آيات قرآنية',
  'أحاديث',
  'قصص الأنبياء',
  'خواطر إيمانية',
];

export const CATEGORIES: Array<'الكل' | ContentCategory> = [
  'الكل',
  ...CONTENT_CATEGORIES,
];

export type AppTab =
  | 'الرئيسية'
  | 'المكتبة'
  | 'المفضلة'
  | 'الإشعارات'
  | 'حسابي'
  | 'لوحة الإدارة';
