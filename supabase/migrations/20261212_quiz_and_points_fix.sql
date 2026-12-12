-- ترقية قسم «اختبر دينك» (1000 سؤال + تحدي 25 سؤال يومياً) وإصلاح نظام النقاط والوصول إلى 5000 نقطة
-- هذا الملف غير تدميري وآمن لإعادة التشغيل (Idempotent) ولا يحذف أو يصفر أي أرصدة قائمة.

create extension if not exists pgcrypto;

-- 1) تحديث جدول النقاط القائم بدون المساس بأرصدة المستخدمين الحالية
alter table public.user_gamification
  alter column points set default 0;

alter table public.user_gamification
  add column if not exists goal_5000_reached_at timestamptz;

alter table public.user_gamification
  add column if not exists last_achievement_label text;

alter table public.user_gamification
  add column if not exists last_achievement_at timestamptz;

-- 2) إضافة مرجع فريد لمنع تكرار احتساب النقاط لنفس السؤال أو نفس الإجراء
alter table public.point_transactions
  add column if not exists source_ref text;

create unique index if not exists uq_point_transactions_idempotent
  on public.point_transactions (user_id, action_key, source_ref)
  where source_ref is not null;

-- 3) جدول بنك أسئلة «اختبر دينك»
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

-- 4) جدول إجابات المستخدمين (يمنع تكرار السؤال أو تكرار نقاطه على مستوى قاعدة البيانات)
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

-- 5) جدول التقدم اليومي لكل مستخدم (25 سؤالاً يومياً بتوقيت القاهرة)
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

-- 6) سياسات أمان الصفوف (RLS)
alter table public.quiz_questions enable row level security;
alter table public.quiz_user_answers enable row level security;
alter table public.quiz_daily_progress enable row level security;

-- لا يُسمح للعميل بقراءة جدول quiz_questions مباشرةً حمايةً للإجابة الصحيحة والتفسير قبل الإجابة؛ الإدارة فقط أو عبر API الخادم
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
