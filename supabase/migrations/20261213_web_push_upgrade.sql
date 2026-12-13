-- زاد المسلم: ترقية نظام Web Push، ربط المستخدمين، المنطقة الزمنية، الصور، والإشعارات المجدولة
-- آمن لإعادة التشغيل (Idempotent) ولا يعدل أو يحذف جدول notifications الحالي

create extension if not exists pgcrypto;

-- 1) ترقية جدول اشتراكات الأجهزة push_subscriptions
alter table public.push_subscriptions
  add column if not exists user_id text,
  add column if not exists timezone text not null default 'Africa/Cairo',
  add column if not exists prayer_lat double precision,
  add column if not exists prayer_lon double precision,
  add column if not exists prayer_city_key text,
  add column if not exists last_sent_map jsonb not null default '{}'::jsonb;

create index if not exists idx_push_subscriptions_user_id
  on public.push_subscriptions (user_id);

create index if not exists idx_push_subscriptions_active_tz
  on public.push_subscriptions (is_active, timezone);

-- 2) ترقية جدول سجل الإشعارات push_logs لدعم الصور الاختيارية
alter table public.push_logs
  add column if not exists image_url text;

-- 3) جدول الإشعارات المجدولة push_scheduled_notifications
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

-- 4) سياسات الأمان (RLS)
alter table public.push_subscriptions enable row level security;
alter table public.push_logs enable row level security;
alter table public.daily_reminders enable row level security;
alter table public.push_scheduled_notifications enable row level security;

-- السماح للأدمن بإدارة جميع اشتراكات الأجهزة
drop policy if exists "admins manage push_subscriptions" on public.push_subscriptions;
create policy "admins manage push_subscriptions" on public.push_subscriptions
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- السماح للمستخدم المسجّل بقراءة وتعديل/حذف اشتراك جهازه المرتبط بحسابه فقط
drop policy if exists "users manage own push_subscriptions" on public.push_subscriptions;
create policy "users manage own push_subscriptions" on public.push_subscriptions
for all to authenticated
using (user_id = auth.uid()::text)
with check (user_id = auth.uid()::text);

-- سياسات الإشعارات المجدولة للأدمن فقط
drop policy if exists "admins manage push_scheduled_notifications" on public.push_scheduled_notifications;
create policy "admins manage push_scheduled_notifications" on public.push_scheduled_notifications
for all to authenticated
using (public.is_admin())
with check (public.is_admin());

-- 5) إضافة قوالب التذكيرات التلقائية الإضافية (أذكار المساء + تذكير يومي بالعبادات) دون مساس بالموجود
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
    'worship_daily',
    'تذكير يومي بالعبادات',
    'تذكير يومي بالطاعات والعبادات',
    'جدّد نيتك اليوم في قراءة وردك من القرآن، والصدقة، وذكر الله، والمحافظة على السنن الرواتب.',
    '/?tab=home',
    '11:00',
    'Africa/Cairo',
    true
  )
on conflict (reminder_key) do nothing;
