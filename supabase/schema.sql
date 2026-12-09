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
  created_at timestamptz not null default now()
);

-- 4) دالة إنشاء الملف الشخصي تلقائياً عند تسجيل أي مستخدم جديد (دور عضو دائماً)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, phone, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'phone', new.phone, ''),
    coalesce(new.raw_user_meta_data->>'full_name', ''),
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
using (true);

drop policy if exists "admins publish notifications" on public.notifications;
create policy "admins publish notifications" on public.notifications
for insert to authenticated
with check (public.is_admin());

drop policy if exists "admins delete notifications" on public.notifications;
create policy "admins delete notifications" on public.notifications
for delete to authenticated
using (public.is_admin());

-- ملاحظة مهمة:
-- لا تسمح أبداً بتغيير الدور من الواجهة. ترقية حساب المالك تتم يدوياً من SQL Editor فقط.
-- بعد إنشاء حسابك وتأكيد البريد الإلكتروني، نفّذ الأمر التالي مع بريدك الحقيقي:
-- update public.profiles set role = 'admin' where email = 'YOUR_EMAIL@example.com';
