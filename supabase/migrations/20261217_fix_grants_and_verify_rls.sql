-- زاد المسلم: إصلاح صلاحيات GRANT على الجداول الـ 21 بالحد الأدنى اللازم دون المساس بسياسات RLS أو البيانات القائمة
-- آمن لإعادة التشغيل (Idempotent) ولا يحذف أو يعدل أي بيانات أو حسابات أو إشعارات أو سياسات RLS.
-- شغّل هذا الملف كاملاً في Supabase > SQL Editor (بصلاحية postgres) بعد المراجعة والموافقة.

-- 1) صلاحيات الـ Schema والتسلسلات والدوال المساعدة
grant usage on schema public to anon, authenticated, service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

do $$
begin
  if to_regprocedure('public.is_admin()') is not null then
    -- يحتاج دور anon إلى EXECUTE على is_admin() لأن سياسة قراءة posts تشمل (is_published = true or public.is_admin())
    -- الدالة SECURITY DEFINER مع SET search_path = public، بلا معاملات، تفحص auth.uid() فقط وتعيد boolean (false للزائر).
    grant execute on function public.is_admin() to anon, authenticated, service_role;
  end if;

  if to_regprocedure('public.set_post_updated_at()') is not null then
    grant execute on function public.set_post_updated_at() to authenticated, service_role;
  end if;
end
$$;

-- 2) تطبيق صلاحيات GRANT/REVOKE بالحد الأدنى اللازم لكل جدول دون المساس بأي سياسة RLS موجودة
do $$
declare
  tbl text;
begin
  -- أ) جدول profiles: سري (لا يُتاح لـ anon أبداً) — القراءة للمستخدم على صفه فقط، والتعديل مقتصر على عمود full_name فقط
  if to_regclass('public.profiles') is not null then
    alter table public.profiles enable row level security;
    revoke all on table public.profiles from public, anon, authenticated;
    grant select on table public.profiles to authenticated;
    grant update (full_name) on table public.profiles to authenticated;
    grant all privileges on table public.profiles to service_role;
  end if;

  -- ب) جدول posts: قراءة المنشور للعامة والمسجلين، والإدارة للأدمن عبر RLS، والكامل لـ service_role
  if to_regclass('public.posts') is not null then
    alter table public.posts enable row level security;
    revoke all on table public.posts from public, anon, authenticated;
    grant select on table public.posts to anon;
    grant select, insert, update, delete on table public.posts to authenticated;
    grant all privileges on table public.posts to service_role;
  end if;

  -- ج) جدول notifications: الحفاظ على نظام الإشعارات اليدوية الحالي — متاح للمسجلين (authenticated) والأدمن حسب RLS الحالية، ومغلق عن anon
  if to_regclass('public.notifications') is not null then
    alter table public.notifications enable row level security;
    revoke all on table public.notifications from public, anon, authenticated;
    grant select, insert, update, delete on table public.notifications to authenticated;
    grant all privileges on table public.notifications to service_role;
  end if;

  -- د) جدول push_subscriptions: سري (لا يُتاح لـ anon أبداً) — كل مستخدم يدير اشتراكه فقط أو الأدمن عبر RLS، والكامل لـ service_role
  if to_regclass('public.push_subscriptions') is not null then
    alter table public.push_subscriptions enable row level security;
    revoke all on table public.push_subscriptions from public, anon, authenticated;
    grant select, insert, update, delete on table public.push_subscriptions to authenticated;
    grant all privileges on table public.push_subscriptions to service_role;
  end if;

  -- هـ) جداول الإدارة والتنبيهات وبنك الأسئلة: مغلقة عن anon، وتخضع لسياسات public.is_admin() لـ authenticated
  foreach tbl in array array[
    'push_logs',
    'push_scheduled_notifications',
    'daily_reminders',
    'quiz_questions'
  ] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I enable row level security;', tbl);
      execute format('revoke all on table public.%I from public, anon, authenticated;', tbl);
      execute format('grant select, insert, update, delete on table public.%I to authenticated;', tbl);
      execute format('grant all privileges on table public.%I to service_role;', tbl);
    end if;
  end loop;

  -- و) جداول تفضيلات المستخدم الخاصة بالقرآن والتذكيرات الإسلامية: مغلقة عن anon وخاصة بكل مستخدم عبر RLS
  foreach tbl in array array[
    'quran_reading_progress',
    'quran_bookmarks',
    'quran_favorites',
    'quran_user_settings',
    'islamic_reminder_preferences'
  ] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I enable row level security;', tbl);
      execute format('revoke all on table public.%I from public, anon, authenticated;', tbl);
      execute format('grant select, insert, update, delete on table public.%I to authenticated;', tbl);
      execute format('grant all privileges on table public.%I to service_role;', tbl);
    end if;
  end loop;

  -- ز) جداول النقاط وسجل المعاملات وإجابات الاختبار ومهام التذكير: قراءة فقط لصاحب الحساب (ممنوع الكتابة من المتصفح)
  foreach tbl in array array[
    'user_gamification',
    'point_transactions',
    'quiz_user_answers',
    'quiz_daily_progress',
    'islamic_reminder_jobs',
    'islamic_reminder_logs'
  ] loop
    if to_regclass('public.' || tbl) is not null then
      execute format('alter table public.%I enable row level security;', tbl);
      execute format('revoke all on table public.%I from public, anon, authenticated;', tbl);
      execute format('grant select on table public.%I to authenticated;', tbl);
      execute format('grant all privileges on table public.%I to service_role;', tbl);
    end if;
  end loop;

  -- ح) جدول app_settings: الوصول من الخادم عبر service_role فقط (ممنوع على anon و authenticated مباشرةً)
  if to_regclass('public.app_settings') is not null then
    alter table public.app_settings enable row level security;
    revoke all on table public.app_settings from public, anon, authenticated;
    grant all privileges on table public.app_settings to service_role;
  end if;

  -- ط) جدول islamic_prayer_times_cache: يقرأه ويديره الخادم فقط عبر service_role
  if to_regclass('public.islamic_prayer_times_cache') is not null then
    alter table public.islamic_prayer_times_cache enable row level security;
    revoke all on table public.islamic_prayer_times_cache from public, anon, authenticated;
    grant all privileges on table public.islamic_prayer_times_cache to service_role;
  end if;
end
$$;

-- 3) تحديث ذاكرة PostgREST schema cache فوراً بعد ضبط الصلاحيات
notify pgrst, 'reload schema';

-- 4) التحقق غير التدميري من دالة is_admin() (المالك، security_definer، search_path، وصلاحية التنفيذ)
select
  p.proname as function_name,
  pg_get_userbyid(p.proowner) as owner_role,
  p.prosecdef as is_security_definer,
  p.proconfig as config_settings,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec,
  has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'is_admin';

-- 5) استعلام فحص غير تدميري لعرض حالة RLS وصلاحيات الأدوار على جميع الجداول الموجودة (والتحقق من أعمدة profiles)
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  has_table_privilege('anon', format('public.%I', c.relname), 'SELECT') as anon_select,
  has_table_privilege('anon', format('public.%I', c.relname), 'INSERT') as anon_insert,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'SELECT') as auth_select,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'INSERT') as auth_insert,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'UPDATE') as auth_update,
  has_table_privilege('authenticated', format('public.%I', c.relname), 'DELETE') as auth_delete,
  has_table_privilege('service_role', format('public.%I', c.relname), 'SELECT') as service_select,
  case
    when c.relname = 'profiles' then has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
    else null
  end as profiles_auth_update_fullname,
  case
    when c.relname = 'profiles' then has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
    else null
  end as profiles_auth_update_role,
  (
    select count(*)
    from pg_policies p
    where p.schemaname = 'public' and p.tablename = c.relname
  ) as rls_policy_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;
