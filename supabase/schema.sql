-- زاد المسلم: قاعدة البيانات وصلاحيات الأمان (RLS)
-- شغّل هذا الملف كاملاً في Supabase > SQL Editor

create extension if not exists pgcrypto;

-- 1) جدول الملفات الشخصية والأدوار
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  phone text,
  full_name text,
  role text not null default 'member' check (role in ('member', 'admin')),
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists avatar_url text;

-- 2) جدول المحتوى الإسلامي (الأدعية، الأذكار، الآيات، الأحاديث، قصص الأنبياء، الخواطر)
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  category text not null default 'أدعية',
  reference text,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ترقية آمنة إذا كان الجدول موجوداً مسبقاً
alter table public.posts add column if not exists reference text;
alter table public.posts add column if not exists is_published boolean not null default true;

-- 3) جدول الإشعارات العامة للأعضاء
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  is_published boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.notifications add column if not exists is_published boolean not null default true;

-- 4) دالة إنشاء الملف الشخصي تلقائياً عند تسجيل أي مستخدم جديد (دور عضو دائماً)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, phone, full_name, avatar_url, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'phone', new.phone, ''),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    nullif(new.raw_user_meta_data->>'avatar_url', ''),
    'member'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- 5) منع أي مستخدم من ترقية نفسه أو تعديل عمود role من الواجهة أو API
create or replace function public.prevent_role_self_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if current_user not in ('postgres', 'supabase_admin', 'service_role') then
      raise exception 'غير مسموح بتغيير الصلاحية من الواجهة. تتم ترقية الأدمن من لوحة SQL فقط.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_self_escalation on public.profiles;
create trigger trg_prevent_role_self_escalation
before update on public.profiles
for each row execute procedure public.prevent_role_self_escalation();

-- 6) تحديث updated_at تلقائياً عند تعديل المنشور
create or replace function public.set_post_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_posts_updated_at on public.posts;
create trigger trg_posts_updated_at
before update on public.posts
for each row execute procedure public.set_post_updated_at();

-- 7) دالة التحقق من صلاحية الأدمن من قاعدة البيانات
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- 8) تفعيل سياسات أمان الصفوف (RLS)
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.notifications enable row level security;

-- سياسات جدول profiles
drop policy if exists "profiles read own" on public.profiles;
create policy "profiles read own" on public.profiles
for select to authenticated
using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles update own name only" on public.profiles;
create policy "profiles update own name only" on public.profiles
for update to authenticated
using (id = auth.uid())
with check (
  id = auth.uid()
  and role = (select p.role from public.profiles p where p.id = auth.uid())
);

-- سياسات جدول posts
drop policy if exists "posts visible to everyone" on public.posts;
create policy "posts visible to everyone" on public.posts
for select to anon, authenticated
using (is_published = true or public.is_admin());

drop policy if exists "admins insert posts" on public.posts;
create policy "admins insert posts" on public.posts
for insert to authenticated
with check (public.is_admin());

drop policy if exists "admins update posts" on public.posts;
create policy "admins update posts" on public.posts
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins delete posts" on public.posts;
create policy "admins delete posts" on public.posts
for delete to authenticated
using (public.is_admin());

-- سياسات جدول notifications
drop policy if exists "notifications visible to signed in" on public.notifications;
create policy "notifications visible to signed in" on public.notifications
for select to authenticated
using (is_published = true or public.is_admin());

drop policy if exists "admins publish notifications" on public.notifications;
create policy "admins publish notifications" on public.notifications
for insert to authenticated
with check (public.is_admin());

drop policy if exists "admins update notifications" on public.notifications;
create policy "admins update notifications" on public.notifications
for update to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "admins delete notifications" on public.notifications;
create policy "admins delete notifications" on public.notifications
for delete to authenticated
using (public.is_admin());

-- تفعيل التحديث الفوري (Supabase Realtime) لجدولي posts و notifications
alter table public.posts replica identity full;
alter table public.notifications replica identity full;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'posts'
  ) then
    alter publication supabase_realtime add table public.posts;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;

-- ملاحظة مهمة:
-- لا تسمح أبداً بتغيير الدور من الواجهة. ترقية حساب المالك تتم يدوياً من SQL Editor فقط.
-- بعد إنشاء حسابك وتأكيد البريد الإلكتروني، نفّذ الأمر التالي مع بريدك الحقيقي:
-- update public.profiles set role = 'admin' where email = 'YOUR_EMAIL@example.com';

-- ============================================================================
-- 9) نظام إشعارات Web Push والتذكيرات اليومية التلقائية
-- ============================================================================

-- جدول اشتراكات الأجهزة (Web Push Subscriptions)
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_id text,
  user_identifier text,
  device_label text,
  user_agent text,
  timezone text not null default 'Africa/Cairo',
  prayer_lat double precision,
  prayer_lon double precision,
  prayer_city_key text,
  last_sent_map jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  preferences jsonb not null default '{"dailyReminders":true,"adhkar":true,"quranAndHadith":true,"salawatAndIstighfar":true,"prayers":true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.push_subscriptions
  add column if not exists user_id text,
  add column if not exists timezone text not null default 'Africa/Cairo',
  add column if not exists prayer_lat double precision,
  add column if not exists prayer_lon double precision,
  add column if not exists prayer_city_key text,
  add column if not exists last_sent_map jsonb not null default '{}'::jsonb;

create index if not exists idx_push_subscriptions_active
  on public.push_subscriptions (is_active);

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions (user_id);

create index if not exists idx_push_subscriptions_active_tz
  on public.push_subscriptions (is_active, timezone);

drop trigger if exists trg_push_subscriptions_updated_at on public.push_subscriptions;
create trigger trg_push_subscriptions_updated_at
before update on public.push_subscriptions
for each row execute procedure public.set_post_updated_at();

-- جدول سجل إرسال إشعارات Web Push
create table if not exists public.push_logs (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  image_url text,
  target_url text not null default '/',
  reminder_type text not null default 'instant',
  total_subscribers integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  status text not null default 'completed',
  error_summary text,
  created_at timestamptz not null default now()
);

alter table public.push_logs add column if not exists image_url text;

create index if not exists idx_push_logs_created_at
  on public.push_logs (created_at desc);

-- جدول الإشعارات المجدولة (Scheduled Web Push)
create table if not exists public.push_scheduled_notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  body text not null,
  image_url text,
  target_url text not null default '/',
  scheduled_for timestamptz not null,
  timezone text not null default 'Africa/Cairo',
  also_save_in_app boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'cancelled', 'failed')),
  error_message text,
  sent_log_id uuid references public.push_logs(id) on delete set null,
  sent_at timestamptz,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_push_scheduled_status_time
  on public.push_scheduled_notifications (status, scheduled_for asc);

drop trigger if exists trg_push_scheduled_updated_at on public.push_scheduled_notifications;
create trigger trg_push_scheduled_updated_at
before update on public.push_scheduled_notifications
for each row execute procedure public.set_post_updated_at();

-- جدول إعدادات التذكيرات اليومية التلقائية
create table if not exists public.daily_reminders (
  id uuid primary key default gen_random_uuid(),
  reminder_key text not null unique,
  reminder_type text not null,
  title text not null,
  message text not null,
  target_url text not null default '/',
  send_time text not null default '06:00',
  timezone text not null default 'Africa/Cairo',
  is_enabled boolean not null default false,
  last_sent_date text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_daily_reminders_enabled
  on public.daily_reminders (is_enabled);

drop trigger if exists trg_daily_reminders_updated_at on public.daily_reminders;
create trigger trg_daily_reminders_updated_at
before update on public.daily_reminders
for each row execute procedure public.set_post_updated_at();

-- تفعيل RLS على جداول Web Push
alter table public.push_subscriptions enable row level security;
alter table public.push_logs enable row level security;
alter table public.daily_reminders enable row level security;
alter table public.push_scheduled_notifications enable row level security;

-- سياسات push_subscriptions
drop policy if exists "admins manage push_subscriptions" on public.push_subscriptions;
create policy "admins manage push_subscriptions" on public.push_subscriptions
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "users manage own push_subscriptions" on public.push_subscriptions;
create policy "users manage own push_subscriptions" on public.push_subscriptions
for all to authenticated
using (user_id = auth.uid()::text)
with check (user_id = auth.uid()::text);

-- سياسات push_logs: للأدمن فقط
drop policy if exists "admins manage push_logs" on public.push_logs;
create policy "admins manage push_logs" on public.push_logs
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- سياسات daily_reminders: للأدمن فقط
drop policy if exists "admins manage daily_reminders" on public.daily_reminders;
create policy "admins manage daily_reminders" on public.daily_reminders
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- سياسات push_scheduled_notifications: للأدمن فقط
drop policy if exists "admins manage push_scheduled_notifications" on public.push_scheduled_notifications;
create policy "admins manage push_scheduled_notifications" on public.push_scheduled_notifications
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- إدراج التذكيرات اليومية الافتراضية
insert into public.daily_reminders (
  reminder_key,
  reminder_type,
  title,
  message,
  target_url,
  send_time,
  timezone,
  is_enabled
)
values
  (
    'adhkar_morning_evening',
    'أذكار الصباح والمساء',
    'حصّن يومك بأذكار الصباح',
    'لا تنسَ قراءة أذكار الصباح، فهي حِصن المسلم وسبب للسكينة والبركة طوال اليوم.',
    '/?tab=library&category=أذكار',
    '06:30',
    'Africa/Cairo',
    true
  ),
  (
    'adhkar_evening',
    'أذكار المساء',
    'وقت أذكار المساء — حصّن نفسك',
    'أمسينا وأمسى الملك لله والحمد لله — لا تنسَ قراءة أذكار المساء للسكينة والحفظ.',
    '/?tab=library&category=أذكار',
    '17:30',
    'Africa/Cairo',
    true
  ),
  (
    'quran_verse',
    'آية قرآنية',
    'آية وتدبر من القرآن الكريم',
    '﴿ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ ﴾ — خصّص دقائق من يومك لتلاوة وردك من كتاب الله.',
    '/?tab=quran',
    '09:00',
    'Africa/Cairo',
    true
  ),
  (
    'worship_daily',
    'تذكير يومي بالعبادات',
    'تذكير يومي بالطاعات والعبادات',
    'جدّد نيتك اليوم في قراءة وردك من القرآن، والصدقة، وذكر الله، والمحافظة على السنن الرواتب.',
    '/?tab=home',
    '11:00',
    'Africa/Cairo',
    true
  ),
  (
    'sahih_hadith',
    'حديث نبوي صحيح',
    'هدي نبوي صحيح',
    'قال رسول الله ﷺ: «أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ تَعَالَى أَدْوَمُهَا وَإِنْ قَلَّ» — متفق عليه.',
    '/?tab=library&category=أحاديث',
    '13:00',
    'Africa/Cairo',
    true
  ),
  (
    'salawat',
    'الصلاة على النبي ﷺ',
    'أكثروا من الصلاة على النبي ﷺ',
    'اللهم صلِّ وسلم وبارك على نبينا محمد وعلى آله وصحبه أجمعين.',
    '/?tab=home',
    '16:00',
    'Africa/Cairo',
    true
  ),
  (
    'istighfar',
    'الاستغفار',
    'وقت الاستغفار والإنابة',
    'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه — فالزم الاستغفار يفتح الله لك أبواب الفرج.',
    '/?tab=home',
    '20:00',
    'Africa/Cairo',
    true
  ),
  (
    'prayers_fajr',
    'تذكير بصلاة الفجر والصلوات الخمس',
    'الصلاة عماد الدين — حافظ على الفجر والصلوات الخمس',
    'بادر إلى تلبية نداء الله في وقته، واحرص على صلاة الفجر والصلوات الخمس بخشوع وطمأنينة.',
    '/?tab=library&category=أدعية',
    '04:45',
    'Africa/Cairo',
    true
  )
on conflict (reminder_key) do nothing;

-- ============================================================================
-- 10) جداول قسم القرآن الكريم (حفظ آخر موضع، العلامات المرجعية، المفضلة، الإعدادات)
-- ============================================================================

-- جدول آخر موضع قراءة لكل مستخدم
create table if not exists public.quran_reading_progress (
  id uuid primary key default gen_random_uuid(),
  user_identifier text not null unique,
  surah_number integer not null check (surah_number between 1 and 114),
  surah_name text not null,
  ayah_number integer not null check (ayah_number >= 1),
  page_number integer not null default 1 check (page_number between 1 and 604),
  juz_number integer not null default 1 check (juz_number between 1 and 30),
  hizb_quarter integer not null default 1 check (hizb_quarter between 1 and 240),
  ayah_text_preview text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_quran_progress_updated_at on public.quran_reading_progress;
create trigger trg_quran_progress_updated_at
before update on public.quran_reading_progress
for each row execute procedure public.set_post_updated_at();

-- جدول العلامات المرجعية للآيات والصفحات
create table if not exists public.quran_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_identifier text not null,
  title text,
  surah_number integer not null check (surah_number between 1 and 114),
  surah_name text not null,
  ayah_number integer not null check (ayah_number >= 1),
  page_number integer not null default 1 check (page_number between 1 and 604),
  juz_number integer not null default 1 check (juz_number between 1 and 30),
  ayah_text text not null,
  note text,
  created_at timestamptz not null default now()
);

alter table public.quran_bookmarks add column if not exists title text;
alter table public.quran_bookmarks drop constraint if exists quran_bookmarks_user_identifier_surah_number_ayah_number_key;

create index if not exists idx_quran_bookmarks_user
  on public.quran_bookmarks (user_identifier, created_at desc);

-- جدول الآيات المفضلة
create table if not exists public.quran_favorites (
  id uuid primary key default gen_random_uuid(),
  user_identifier text not null,
  surah_number integer not null check (surah_number between 1 and 114),
  surah_name text not null,
  ayah_number integer not null check (ayah_number >= 1),
  page_number integer not null default 1 check (page_number between 1 and 604),
  juz_number integer not null default 1 check (juz_number between 1 and 30),
  ayah_text text not null,
  created_at timestamptz not null default now(),
  unique (user_identifier, surah_number, ayah_number)
);

create index if not exists idx_quran_favorites_user
  on public.quran_favorites (user_identifier, created_at desc);

-- جدول إعدادات القراءة لكل مستخدم
create table if not exists public.quran_user_settings (
  id uuid primary key default gen_random_uuid(),
  user_identifier text not null unique,
  font_size integer not null default 22 check (font_size between 16 and 40),
  reading_theme text not null default 'obsidian' check (reading_theme in ('obsidian', 'emerald-night', 'warm-sepia')),
  view_mode text not null default 'mushaf' check (view_mode in ('mushaf', 'ayah')),
  show_translation boolean not null default false,
  preferred_tafsir text not null default 'muyassar',
  preferred_reciter text not null default 'ar.alafasy',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_quran_settings_updated_at on public.quran_user_settings;
create trigger trg_quran_settings_updated_at
before update on public.quran_user_settings
for each row execute procedure public.set_post_updated_at();

-- تفعيل سياسات أمان الصفوف (RLS) على جداول القرآن الكريم
alter table public.quran_reading_progress enable row level security;
alter table public.quran_bookmarks enable row level security;
alter table public.quran_favorites enable row level security;
alter table public.quran_user_settings enable row level security;

drop policy if exists "users manage own quran progress" on public.quran_reading_progress;
create policy "users manage own quran progress" on public.quran_reading_progress
for all to authenticated
using (user_identifier = auth.uid()::text)
with check (user_identifier = auth.uid()::text);

drop policy if exists "users manage own quran bookmarks" on public.quran_bookmarks;
create policy "users manage own quran bookmarks" on public.quran_bookmarks
for all to authenticated
using (user_identifier = auth.uid()::text)
with check (user_identifier = auth.uid()::text);

drop policy if exists "users manage own quran favorites" on public.quran_favorites;
create policy "users manage own quran favorites" on public.quran_favorites
for all to authenticated
using (user_identifier = auth.uid()::text)
with check (user_identifier = auth.uid()::text);

drop policy if exists "users manage own quran settings" on public.quran_user_settings;
create policy "users manage own quran settings" on public.quran_user_settings
for all to authenticated
using (user_identifier = auth.uid()::text)
with check (user_identifier = auth.uid()::text);

-- ============================================================================
-- 11) إعدادات المنصة العامة (ضبط فرق التاريخ الهجري وإعدادات مواقيت الصلاة)
-- ============================================================================

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
before update on public.app_settings
for each row execute procedure public.set_post_updated_at();

alter table public.app_settings enable row level security;
-- الوصول عبر الخادم باستخدام service_role فقط (لا سياسات أو صلاحيات لـ anon أو authenticated)

-- ============================================================================
-- 12) نظام النقاط ودعوة الأصدقاء (Gamification & Referrals)
-- ============================================================================

create table if not exists public.user_gamification (
  user_id text primary key,
  display_name text not null default 'عضو زاد المسلم',
  avatar_url text,
  points integer not null default 0 check (points >= 0),
  referral_code text not null unique,
  referred_by text,
  referrals_count integer not null default 0 check (referrals_count >= 0),
  streak_days integer not null default 0 check (streak_days >= 0),
  last_checkin_date text,
  daily_tasbih_awards_date text,
  daily_tasbih_awards_count integer not null default 0,
  daily_quran_award_date text,
  push_bonus_awarded boolean not null default false,
  goal_5000_reached_at timestamptz,
  last_achievement_label text,
  last_achievement_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.user_gamification alter column points set default 0;
alter table public.user_gamification add column if not exists goal_5000_reached_at timestamptz;
alter table public.user_gamification add column if not exists last_achievement_label text;
alter table public.user_gamification add column if not exists last_achievement_at timestamptz;

create index if not exists idx_user_gamification_points
  on public.user_gamification (points desc);

create index if not exists idx_user_gamification_refcode
  on public.user_gamification (referral_code);

drop trigger if exists trg_user_gamification_updated_at on public.user_gamification;
create trigger trg_user_gamification_updated_at
before update on public.user_gamification
for each row execute procedure public.set_post_updated_at();

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  action_key text not null,
  label text not null,
  points integer not null,
  source_ref text,
  created_at timestamptz not null default now()
);

alter table public.point_transactions add column if not exists source_ref text;

create index if not exists idx_point_transactions_user
  on public.point_transactions (user_id, created_at desc);

create unique index if not exists uq_point_transactions_idempotent
  on public.point_transactions (user_id, action_key, source_ref)
  where source_ref is not null;

alter table public.user_gamification enable row level security;
alter table public.point_transactions enable row level security;

drop policy if exists "users read own gamification" on public.user_gamification;
create policy "users read own gamification" on public.user_gamification
for select to authenticated
using (user_id = auth.uid()::text);

drop policy if exists "users read own point transactions" on public.point_transactions;
create policy "users read own point transactions" on public.point_transactions
for select to authenticated
using (user_id = auth.uid()::text);

-- ============================================================================
-- 13) قسم «اختبر دينك» (1000 سؤال + التحدي اليومي 25 سؤالاً + حفظ الإجابات)
-- ============================================================================

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  seed_key text unique,
  category text not null check (
    category in (
      'القرآن الكريم وعلومه',
      'تفسير القرآن ومعاني الآيات',
      'الحديث النبوي',
      'السيرة النبوية',
      'الصحابة والتابعون',
      'العقيدة والتوحيد',
      'الفقه وأحكام العبادات',
      'الأنبياء والقصص القرآني',
      'الأخلاق والآداب الإسلامية',
      'التاريخ الإسلامي والمعلومات الدينية العامة'
    )
  ),
  difficulty text not null default 'متوسط' check (difficulty in ('سهل', 'متوسط', 'متقدم')),
  question text not null,
  options jsonb not null,
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text not null,
  wrong_options_note text,
  reference text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_quiz_questions_active_cat
  on public.quiz_questions (is_active, category);

create index if not exists idx_quiz_questions_difficulty
  on public.quiz_questions (difficulty);

drop trigger if exists trg_quiz_questions_updated_at on public.quiz_questions;
create trigger trg_quiz_questions_updated_at
before update on public.quiz_questions
for each row execute procedure public.set_post_updated_at();

create table if not exists public.quiz_user_answers (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  question_id uuid not null references public.quiz_questions(id) on delete cascade,
  day_date date not null,
  selected_index smallint not null check (selected_index between 0 and 3),
  is_correct boolean not null,
  points_awarded integer not null default 0 check (points_awarded in (0, 10)),
  answered_at timestamptz not null default now(),
  unique (user_id, question_id)
);

create index if not exists idx_quiz_user_answers_user_day
  on public.quiz_user_answers (user_id, day_date);

create index if not exists idx_quiz_user_answers_question
  on public.quiz_user_answers (question_id);

create table if not exists public.quiz_daily_progress (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  day_date date not null,
  question_ids jsonb not null default '[]'::jsonb,
  answered_count integer not null default 0 check (answered_count between 0 and 25),
  correct_count integer not null default 0 check (correct_count between 0 and 25),
  points_earned integer not null default 0 check (points_earned >= 0),
  status text not null default 'not_started' check (status in ('not_started', 'in_progress', 'completed')),
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day_date)
);

create index if not exists idx_quiz_daily_progress_user
  on public.quiz_daily_progress (user_id, day_date desc);

drop trigger if exists trg_quiz_daily_progress_updated_at on public.quiz_daily_progress;
create trigger trg_quiz_daily_progress_updated_at
before update on public.quiz_daily_progress
for each row execute procedure public.set_post_updated_at();

alter table public.quiz_questions enable row level security;
alter table public.quiz_user_answers enable row level security;
alter table public.quiz_daily_progress enable row level security;

drop policy if exists "admins manage quiz_questions" on public.quiz_questions;
create policy "admins manage quiz_questions" on public.quiz_questions
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "users read own quiz answers" on public.quiz_user_answers;
create policy "users read own quiz answers" on public.quiz_user_answers
for select to authenticated
using (user_id = auth.uid()::text or public.is_admin());

drop policy if exists "users read own quiz progress" on public.quiz_daily_progress;
create policy "users read own quiz progress" on public.quiz_daily_progress
for select to authenticated
using (user_id = auth.uid()::text or public.is_admin());

-- ============================================================================
-- 14) صلاحيات الأدوار (GRANT / REVOKE) بالحد الأدنى اللازم دون تعطيل RLS
-- ============================================================================
grant usage on schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on function public.is_admin() to anon, authenticated, service_role;
grant execute on function public.set_post_updated_at() to authenticated, service_role;

revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name) on table public.profiles to authenticated;
grant all privileges on table public.profiles to service_role;

revoke all on table public.posts from public, anon, authenticated;
grant select on table public.posts to anon;
grant select, insert, update, delete on table public.posts to authenticated;
grant all privileges on table public.posts to service_role;

revoke all on table public.notifications from public, anon, authenticated;
grant select, insert, update, delete on table public.notifications to authenticated;
grant all privileges on table public.notifications to service_role;

revoke all on table public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on table public.push_subscriptions to authenticated;
grant all privileges on table public.push_subscriptions to service_role;

revoke all on table public.push_logs, public.push_scheduled_notifications, public.daily_reminders, public.quiz_questions from public, anon, authenticated;
grant select, insert, update, delete on table public.push_logs, public.push_scheduled_notifications, public.daily_reminders, public.quiz_questions to authenticated;
grant all privileges on table public.push_logs, public.push_scheduled_notifications, public.daily_reminders, public.quiz_questions to service_role;

revoke all on table public.quran_reading_progress, public.quran_bookmarks, public.quran_favorites, public.quran_user_settings from public, anon, authenticated;
grant select, insert, update, delete on table public.quran_reading_progress, public.quran_bookmarks, public.quran_favorites, public.quran_user_settings to authenticated;
grant all privileges on table public.quran_reading_progress, public.quran_bookmarks, public.quran_favorites, public.quran_user_settings to service_role;

revoke all on table public.user_gamification, public.point_transactions, public.quiz_user_answers, public.quiz_daily_progress from public, anon, authenticated;
grant select on table public.user_gamification, public.point_transactions, public.quiz_user_answers, public.quiz_daily_progress to authenticated;
grant all privileges on table public.user_gamification, public.point_transactions, public.quiz_user_answers, public.quiz_daily_progress to service_role;

revoke all on table public.app_settings from public, anon, authenticated;
grant all privileges on table public.app_settings to service_role;


