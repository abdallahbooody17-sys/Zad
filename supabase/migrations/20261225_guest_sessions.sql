-- ============================================================================
-- زاد المسلم — جدول جلسات الزوار المستقل (Guest Mode)
-- ----------------------------------------------------------------------------
-- جدول إضافي مستقل تماماً:
--   - لا يعدّل أو يحذف أو يعيد إنشاء أي جدول موجود.
--   - لا يمس المنشورات الـ326 أو الحسابات أو النقاط أو الإشعارات أو التذكيرات.
--   - الوصول المباشر مغلق أمام anon و authenticated، ويُدار حصراً عبر الخادم
--     باستخدام service_role.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.guest_sessions (
  guest_id TEXT PRIMARY KEY,
  device_token_hash TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL DEFAULT 'زائر',
  country_code TEXT NULL,
  timezone TEXT NULL,
  converted_user_id TEXT NULL,
  converted_at TIMESTAMPTZ NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.guest_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.guest_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.guest_sessions TO service_role;

CREATE INDEX IF NOT EXISTS idx_guest_sessions_last_seen
  ON public.guest_sessions (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_converted_user
  ON public.guest_sessions (converted_user_id)
  WHERE converted_user_id IS NOT NULL;
