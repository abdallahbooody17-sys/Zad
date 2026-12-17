-- زاد المسلم: إنشاء الجداول الـ 6 الناقصة فقط (المستخرجة من schema.sql و migrations وحسب استخدام src و server الفعلي)
-- الجداول: app_settings, user_gamification, point_transactions, quiz_questions, quiz_user_answers, quiz_daily_progress
-- آمن وغير تدميري: لا يحتوي على DROP أو TRUNCATE، ولا يمس أي جدول موجود أو بيانات المستخدمين الـ 33
-- ولا يغيّر أي Triggers أو سياسات RLS على الجداول الموجودة.

create extension if not exists pgcrypto;

-- ضمان وجود الدالة المساعدة set_post_updated_at فقط إذا لم تكن موجودة (دون المساس بالدالة إن وُجدت)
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
-- 1) إعدادات المنصة العامة (app_settings)
-- الاستخدام في الكود: server/app.ts فقط عبر getSupabaseAdminClient() (service_role)
-- لا يُقرأ ولا يُكتب من الواجهة src/ مطلقاً
-- ============================================================================
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

revoke all on table public.app_settings from public, anon, authenticated;
grant all privileges on table public.app_settings to service_role;

-- ============================================================================
-- 2) نظام النقاط ودعوة الأصدقاء (user_gamification & point_transactions)
-- الاستخدام في الكود: server/gamification.ts و server/app.ts عبر service_role
-- صلاحية القراءة للمستخدم المسجل على صفه فقط عبر RLS، بدون أي تعديل مباشر من المتصفح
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

alter table public.user_gamification enable row level security;

revoke all on table public.user_gamification from public, anon, authenticated;
grant select on table public.user_gamification to authenticated;
grant all privileges on table public.user_gamification to service_role;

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

alter table public.point_transactions enable row level security;

revoke all on table public.point_transactions from public, anon, authenticated;
grant select on table public.point_transactions to authenticated;
grant all privileges on table public.point_transactions to service_role;

-- ============================================================================
-- 3) قسم «اختبر دينك» (quiz_questions, quiz_user_answers, quiz_daily_progress)
-- الاستخدام في الكود: server/quiz.ts و server/gamification.ts و server/app.ts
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

alter table public.quiz_questions enable row level security;

-- حماية الإجابات الصحيحة من القراءة المباشرة للزوار أو الأعضاء؛ الإدارة عبر RLS والخادم عبر service_role
revoke all on table public.quiz_questions from public, anon, authenticated;
grant select, insert, update, delete on table public.quiz_questions to authenticated;
grant all privileges on table public.quiz_questions to service_role;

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

alter table public.quiz_user_answers enable row level security;

revoke all on table public.quiz_user_answers from public, anon, authenticated;
grant select on table public.quiz_user_answers to authenticated;
grant all privileges on table public.quiz_user_answers to service_role;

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

alter table public.quiz_daily_progress enable row level security;

revoke all on table public.quiz_daily_progress from public, anon, authenticated;
grant select on table public.quiz_daily_progress to authenticated;
grant all privileges on table public.quiz_daily_progress to service_role;

-- ============================================================================
-- 4) Triggers و Policies للجداول الـ 6 الجديدة فقط (بإنشاء شرطي دون DROP)
-- ============================================================================
do $$
begin
  -- Triggers على الجداول الجديدة فقط
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'app_settings' and t.tgname = 'trg_app_settings_updated_at'
  ) then
    execute 'create trigger trg_app_settings_updated_at before update on public.app_settings for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'user_gamification' and t.tgname = 'trg_user_gamification_updated_at'
  ) then
    execute 'create trigger trg_user_gamification_updated_at before update on public.user_gamification for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'quiz_questions' and t.tgname = 'trg_quiz_questions_updated_at'
  ) then
    execute 'create trigger trg_quiz_questions_updated_at before update on public.quiz_questions for each row execute procedure public.set_post_updated_at()';
  end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'quiz_daily_progress' and t.tgname = 'trg_quiz_daily_progress_updated_at'
  ) then
    execute 'create trigger trg_quiz_daily_progress_updated_at before update on public.quiz_daily_progress for each row execute procedure public.set_post_updated_at()';
  end if;

  -- سياسات RLS للجداول الجديدة فقط (app_settings بلا سياسات لـ anon/authenticated لأن الوصول عبر service_role فقط)
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_gamification' and policyname = 'users read own gamification'
  ) then
    execute 'create policy "users read own gamification" on public.user_gamification for select to authenticated using (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'point_transactions' and policyname = 'users read own point transactions'
  ) then
    execute 'create policy "users read own point transactions" on public.point_transactions for select to authenticated using (user_id = auth.uid()::text)';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'quiz_questions' and policyname = 'admins manage quiz_questions'
  ) then
    execute 'create policy "admins manage quiz_questions" on public.quiz_questions for all to authenticated using (public.is_admin()) with check (public.is_admin())';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'quiz_user_answers' and policyname = 'users read own quiz answers'
  ) then
    execute 'create policy "users read own quiz answers" on public.quiz_user_answers for select to authenticated using (user_id = auth.uid()::text or public.is_admin())';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'quiz_daily_progress' and policyname = 'users read own quiz progress'
  ) then
    execute 'create policy "users read own quiz progress" on public.quiz_daily_progress for select to authenticated using (user_id = auth.uid()::text or public.is_admin())';
  end if;
end
$$;

-- ============================================================================
-- 5) تحديث ذاكرة PostgREST وفحص الجداول الـ 6 الجديدة (استعلام قراءة غير تدميري)
-- ============================================================================
notify pgrst, 'reload schema';

select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', format('public.%I', c.relname), 'SELECT') as anon_select,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'SELECT') as auth_select,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'INSERT') as auth_insert,
  has_table_privilege('service_role', format('public.%I', c.relname), 'SELECT') as service_select,
  (
    select count(*)
    from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  ) as rls_policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in (
    'app_settings',
    'user_gamification',
    'point_transactions',
    'quiz_questions',
    'quiz_user_answers',
    'quiz_daily_progress'
  )
order by c.relname;
