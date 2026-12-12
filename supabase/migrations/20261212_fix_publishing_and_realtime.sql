-- زاد المسلم: ترقية آمنة وقابلة لإعادة التنفيذ لإصلاح نظام النشر والإشعارات والتحديث الفوري (Realtime)
-- شغّل هذا الملف كاملاً في Supabase > SQL Editor دون التأثير على أي بيانات موجودة

create extension if not exists pgcrypto;

-- 1) التأكد من وجود الأعمدة المطلوبة في profiles و posts و notifications
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists avatar_url text;

alter table public.posts add column if not exists reference text;
alter table public.posts add column if not exists is_published boolean not null default true;
alter table public.posts add column if not exists created_at timestamptz not null default now();
alter table public.posts add column if not exists updated_at timestamptz not null default now();

alter table public.notifications add column if not exists is_published boolean not null default true;
alter table public.notifications add column if not exists created_at timestamptz not null default now();

-- 2) تحديث دالة إنشاء الملف الشخصي تلقائياً لحفظ الاسم والهاتف والصورة الشخصية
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

-- 3) التأكد من دالة التحقق من صلاحية الأدمن (security definer)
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

-- 4) تفعيل RLS وضبط سياسات posts و notifications بشكل آمن
alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.notifications enable row level security;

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

-- 5) تفعيل التحديث الفوري (Supabase Realtime) لجدولي posts و notifications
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
