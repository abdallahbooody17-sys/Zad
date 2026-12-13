-- زاد المسلم: نظام «التذكيرات الإسلامية التلقائية» المستقل تماماً عن الإشعارات اليدوية
-- آمن لإعادة التشغيل (Idempotent) ولا يعدّل أو يحذف جدول notifications أو push_logs أو daily_reminders

create extension if not exists pgcrypto;

-- 1) تفضيلات التذكيرات الإسلامية لكل مستخدم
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

drop trigger if exists trg_islamic_reminder_preferences_updated_at on public.islamic_reminder_preferences;
create trigger trg_islamic_reminder_preferences_updated_at
before update on public.islamic_reminder_preferences
for each row execute procedure public.set_post_updated_at();

-- 2) ذاكرة تخزين مواقيت الصلاة المحسوبة حسب التاريخ والموقع وطريقة الحساب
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

-- 3) جدول المهام المجدولة لكل مستخدم مع مفتاح منع التكرار الفريد
create table if not exists public.islamic_reminder_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.islamic_reminder_preferences(user_id) on delete cascade,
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

drop trigger if exists trg_islamic_reminder_jobs_updated_at on public.islamic_reminder_jobs;
create trigger trg_islamic_reminder_jobs_updated_at
before update on public.islamic_reminder_jobs
for each row execute procedure public.set_post_updated_at();

-- 4) سجل الإرسال المستقل لمنع تكرار أي تذكير لنفس المستخدم ونفس الموعد واليوم
create table if not exists public.islamic_reminder_logs (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.islamic_reminder_preferences(user_id) on delete cascade,
  job_id uuid references public.islamic_reminder_jobs(id) on delete set null,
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

-- 5) تفعيل أمان الصفوف (RLS) وسياسات الخصوصية لكل مستخدم
alter table public.islamic_reminder_preferences enable row level security;
alter table public.islamic_prayer_times_cache enable row level security;
alter table public.islamic_reminder_jobs enable row level security;
alter table public.islamic_reminder_logs enable row level security;

drop policy if exists "users manage own islamic reminder preferences" on public.islamic_reminder_preferences;
create policy "users manage own islamic reminder preferences"
on public.islamic_reminder_preferences
for all to authenticated
using (user_id = auth.uid()::text)
with check (user_id = auth.uid()::text);

drop policy if exists "anyone authenticated can read cached prayer times" on public.islamic_prayer_times_cache;
create policy "anyone authenticated can read cached prayer times"
on public.islamic_prayer_times_cache
for select to anon, authenticated
using (true);

drop policy if exists "users read own islamic reminder jobs" on public.islamic_reminder_jobs;
create policy "users read own islamic reminder jobs"
on public.islamic_reminder_jobs
for select to authenticated
using (user_id = auth.uid()::text);

drop policy if exists "users read own islamic reminder logs" on public.islamic_reminder_logs;
create policy "users read own islamic reminder logs"
on public.islamic_reminder_logs
for select to authenticated
using (user_id = auth.uid()::text);
