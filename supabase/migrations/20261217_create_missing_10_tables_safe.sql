-- زاد المسلم: إنشاء الجداول الـ 10 الناقصة فقط (من ضمنها app_settings) بشكل آمن وغير تدميري
-- خالٍ تماماً من DROP و DELETE و TRUNCATE، ولا يسقط أو يعيد إنشاء أي Policy أو Trigger موجود،
-- ولا يمس أي من الجداول الـ 11 القائمة أو حسابات المستخدمين الـ 33 أو نظام الإشعارات اليدوية.

create extension if not exists pgcrypto;

-- إنشاء دالة set_post_updated_at فقط إذا لم تكن موجودة (بدون استبدال أو حذف)
do $$
begin
  if to_regprocedure('public.set_post_updated_at()') is null then
    execute $ddl$
      create function public.set_post_updated_at()
      returns trigger
      language plpgsql
      as $fn$
      begin
        new.updated_at = now();
        return new;
      end;
      $fn$;
    $ddl$;
  end if;
end
$$;

-- ============================================================================
-- 1) جدول app_settings (إعدادات المنصة العامة — وصول من الخادم عبر service_role فقط)
-- ============================================================================
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

-- ============================================================================
-- 2) نظام النقاط ودعوة الأصدقاء (user_gamification, point_transactions)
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

create index if not exists idx_user_gamification_points
  on public.user_gamification (points desc);

create index if not exists idx_user_gamification_refcode
  on public.user_gamification (referral_code);

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  action_key text not null,
  label text not null,
  points integer not null,
  source_ref text,
  created_at timestamptz not null default now()
);

create index if not exists idx_point_transactions_user
  on public.point_transactions (user_id, created_at desc);

create unique index if not exists uq_point_transactions_idempotent
  on public.point_transactions (user_id, action_key, source_ref)
  where source_ref is not null;

alter table public.user_gamification enable row level security;
alter table public.point_transactions enable row level security;

-- ============================================================================
-- 3) قسم «اختبر دينك» (quiz_questions, quiz_user_answers, quiz_daily_progress)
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

create table if not exists public.quiz_user_answers (
  id uuid primary key default gen_random_uuid(),
  user_id text not null,
  question_id uuid not null references public.quiz_questions(id),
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

alter table public.quiz_questions enable row level security;
alter table public.quiz_user_answers enable row level security;
alter table public.quiz_daily_progress enable row level security;

-- ============================================================================
-- 4) نظام التذكيرات الإسلامية التلقائية (islamic_reminder_*)
-- ============================================================================
create table if not exists public.islamic_reminder_preferences (
  user_id text primary key,
  master_enabled boolean not null default true,
  timezone text not null default 'Africa/Cairo',
  city_key text default 'cairo',
  city_name text not null default 'القاهرة، مصر',
  latitude double precision not null default 30.0444,
  longitude double precision not null default 31.2357,
  calculation_method integer not null default 5 check (calculation_method in (1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14)),

  morning_adhkar_enabled boolean not null default true,
  morning_adhkar_time text not null default '06:00' check (morning_adhkar_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),

  evening_adhkar_enabled boolean not null default true,
  evening_adhkar_time text not null default '17:00' check (evening_adhkar_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),

  daily_quran_enabled boolean not null default true,
  daily_quran_time text not null default '20:00' check (daily_quran_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),

  salawat_enabled boolean not null default true,
  salawat_interval_hours integer not null default 4 check (salawat_interval_hours between 1 and 12),
  salawat_start_time text not null default '08:00' check (salawat_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),

  istighfar_enabled boolean not null default true,
  istighfar_interval_hours integer not null default 4 check (istighfar_interval_hours between 1 and 12),
  istighfar_start_time text not null default '09:00' check (istighfar_start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),

  prayers_enabled boolean not null default true,
  fajr_enabled boolean not null default true,
  dhuhr_enabled boolean not null default true,
  asr_enabled boolean not null default true,
  maghrib_enabled boolean not null default true,
  isha_enabled boolean not null default true,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_islamic_pref_enabled
  on public.islamic_reminder_preferences (master_enabled, timezone);

create table if not exists public.islamic_prayer_times_cache (
  cache_key text primary key,
  local_date date not null,
  lat_round double precision not null,
  lon_round double precision not null,
  calculation_method integer not null,
  timezone text not null,
  fajr_time text not null,
  dhuhr_time text not null,
  asr_time text not null,
  maghrib_time text not null,
  isha_time text not null,
  fetched_at timestamptz not null default now()
);

create index if not exists idx_islamic_prayer_cache_date
  on public.islamic_prayer_times_cache (local_date desc);

create table if not exists public.islamic_reminder_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.islamic_reminder_preferences(user_id),
  dedupe_key text not null unique,
  reminder_type text not null check (
    reminder_type in (
      'morning_adhkar',
      'evening_adhkar',
      'daily_quran',
      'salawat',
      'istighfar',
      'five_prayers'
    )
  ),
  slot_key text not null,
  local_date date not null,
  timezone text not null,
  scheduled_hhmm text not null,
  scheduled_at_utc timestamptz not null,
  title text not null,
  body text not null,
  target_url text not null default '/',
  status text not null default 'pending' check (status in ('pending', 'processing', 'sent', 'skipped', 'failed')),
  attempt_count integer not null default 0,
  last_error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_islamic_jobs_user_date
  on public.islamic_reminder_jobs (user_id, local_date desc);

create index if not exists idx_islamic_jobs_due
  on public.islamic_reminder_jobs (status, scheduled_at_utc asc);

create table if not exists public.islamic_reminder_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.islamic_reminder_preferences(user_id),
  job_id uuid references public.islamic_reminder_jobs(id),
  dedupe_key text not null unique,
  reminder_type text not null check (
    reminder_type in (
      'morning_adhkar',
      'evening_adhkar',
      'daily_quran',
      'salawat',
      'istighfar',
      'five_prayers',
      'test'
    )
  ),
  slot_key text not null,
  local_date date not null,
  timezone text not null,
  scheduled_hhmm text not null,
  title text not null,
  body text not null,
  target_url text not null default '/',
  devices_targeted integer not null default 0,
  devices_sent integer not null default 0,
  devices_failed integer not null default 0,
  expired_cleaned integer not null default 0,
  status text not null check (status in ('sent', 'partial', 'no_devices', 'skipped', 'failed')),
  error_message text,
  sent_at timestamptz not null default now()
);

create index if not exists idx_islamic_logs_user_sent
  on public.islamic_reminder_logs (user_id, sent_at desc);

create unique index if not exists uq_islamic_logs_user_type_date_slot
  on public.islamic_reminder_logs (user_id, reminder_type, local_date, slot_key);

alter table public.islamic_reminder_preferences enable row level security;
alter table public.islamic_prayer_times_cache enable row level security;
alter table public.islamic_reminder_jobs enable row level security;
alter table public.islamic_reminder_logs enable row level security;

-- ============================================================================
-- 5) إضافة Triggers و Policies للجداول الـ 10 الجديدة فقط إذا لم تكن موجودة (بدون DROP)
-- ============================================================================
do $$
begin
  -- Triggers للجداول الجديدة فقط
  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'app_settings' and t.tgname = 'trg_app_settings_updated_at'
  ) then
    execute 'create trigger trg_app_settings_updated_at before update on public.app_settings for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'user_gamification' and t.tgname = 'trg_user_gamification_updated_at'
  ) then
    execute 'create trigger trg_user_gamification_updated_at before update on public.user_gamification for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'quiz_questions' and t.tgname = 'trg_quiz_questions_updated_at'
  ) then
    execute 'create trigger trg_quiz_questions_updated_at before update on public.quiz_questions for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'quiz_daily_progress' and t.tgname = 'trg_quiz_daily_progress_updated_at'
  ) then
    execute 'create trigger trg_quiz_daily_progress_updated_at before update on public.quiz_daily_progress for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'islamic_reminder_preferences' and t.tgname = 'trg_islamic_reminder_preferences_updated_at'
  ) then
    execute 'create trigger trg_islamic_reminder_preferences_updated_at before update on public.islamic_reminder_preferences for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'islamic_reminder_jobs' and t.tgname = 'trg_islamic_reminder_jobs_updated_at'
  ) then
    execute 'create trigger trg_islamic_reminder_jobs_updated_at before update on public.islamic_reminder_jobs for each row execute procedure public.set_post_updated_at()';
  end if;

  -- Policies للجداول الجديدة فقط (app_settings و islamic_prayer_times_cache بلا سياسات للعملاء: وصول service_role فقط)
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'user_gamification' and policyname = 'users read own gamification'
  ) then
    execute 'create policy "users read own gamification" on public.user_gamification for select to authenticated using (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'point_transactions' and policyname = 'users read own point transactions'
  ) then
    execute 'create policy "users read own point transactions" on public.point_transactions for select to authenticated using (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'quiz_questions' and policyname = 'admins manage quiz_questions'
  ) then
    execute 'create policy "admins manage quiz_questions" on public.quiz_questions for all to authenticated using (public.is_admin()) with check (public.is_admin())';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'quiz_user_answers' and policyname = 'users read own quiz answers'
  ) then
    execute 'create policy "users read own quiz answers" on public.quiz_user_answers for select to authenticated using (user_id = auth.uid()::text or public.is_admin())';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'quiz_daily_progress' and policyname = 'users read own quiz progress'
  ) then
    execute 'create policy "users read own quiz progress" on public.quiz_daily_progress for select to authenticated using (user_id = auth.uid()::text or public.is_admin())';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'islamic_reminder_preferences' and policyname = 'users manage own islamic reminder preferences'
  ) then
    execute 'create policy "users manage own islamic reminder preferences" on public.islamic_reminder_preferences for all to authenticated using (user_id = auth.uid()::text) with check (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'islamic_reminder_jobs' and policyname = 'users read own islamic reminder jobs'
  ) then
    execute 'create policy "users read own islamic reminder jobs" on public.islamic_reminder_jobs for select to authenticated using (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'islamic_reminder_logs' and policyname = 'users read own islamic reminder logs'
  ) then
    execute 'create policy "users read own islamic reminder logs" on public.islamic_reminder_logs for select to authenticated using (user_id = auth.uid()::text)';
  end if;
end
$$;
