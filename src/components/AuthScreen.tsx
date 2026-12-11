import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type { Profile, UserRole } from '../types';

interface AuthScreenProps {
  onMemberAuthenticated: (
    user: { id: string; email: string; phone?: string },
    profile: Profile | null,
    memberToken?: string | null,
    supabaseSession?: { access_token: string; refresh_token: string } | null,
    referralMessage?: string | null
  ) => Promise<void> | void;
  onAdminAuthenticated: (token: string) => Promise<void> | void;
}

interface AdminStatus {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
}

function isValidEgyptianPhone(phone: string): boolean {
  return /^(010|011|012|015)\d{8}$/.test(phone);
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onMemberAuthenticated,
  onAdminAuthenticated,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authType, setAuthType] = useState<UserRole>('member');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: 'info' | 'error' | 'success';
  } | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRef = params.get('ref')?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (urlRef && urlRef.length >= 4) {
        setReferralCode(urlRef);
        setAuthMode('signup');
        localStorage.setItem('zad_pending_ref', urlRef);
        return;
      }
      const savedRef = localStorage.getItem('zad_pending_ref')?.trim().toUpperCase();
      if (savedRef) {
        setReferralCode(savedRef);
      }
    } catch {
      // Ignore storage/URL errors
    }
  }, []);

  useEffect(() => {
    if (authType !== 'admin') return;
    let active = true;
    setLoadingStatus(true);
    fetch('/api/admin/status')
      .then((res) => res.json())
      .then((data: AdminStatus) => {
        if (active) setAdminStatus(data);
      })
      .catch(() => {
        if (active) setAdminStatus({ configured: true, mode: 'env' });
      })
      .finally(() => {
        if (active) setLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [authType]);

  function handlePhoneChange(raw: string) {
    // Allow strictly English ASCII digits, max 11 digits
    const clean = raw.replace(/[^0-9]/g, '').slice(0, 11);
    setPhone(clean);
    if (/[٠-٩۰-۹]/.test(raw)) {
      setStatusMessage({
        text: 'يرجى كتابة رقم الهاتف بالأرقام الإنجليزية (0-9) فقط.',
        tone: 'info',
      });
    } else if (statusMessage) {
      setStatusMessage(null);
    }
  }

  async function handleMemberSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhone = phone.trim();

    if (authMode === 'signup' && fullName.trim().length < 2) {
      setStatusMessage({
        text: 'يرجى كتابة اسمك (حرفين على الأقل).',
        tone: 'error',
      });
      return;
    }

    if (!isValidEgyptianPhone(cleanPhone)) {
      setStatusMessage({
        text: 'أدخل رقم هاتف من 11 رقماً بالإنجليزية يبدأ بـ 010 أو 011 أو 012 أو 015.',
        tone: 'error',
      });
      return;
    }

    if (!password) {
      setStatusMessage({
        text: 'يرجى إدخال كلمة المرور.',
        tone: 'error',
      });
      return;
    }

    if (authMode === 'signup' && password.length < 6) {
      setStatusMessage({
        text: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
        tone: 'error',
      });
      return;
    }

    setBusy(true);
    setStatusMessage(null);

    try {
      const endpoint =
        authMode === 'signup' ? '/api/member/register' : '/api/member/login';

      const body =
        authMode === 'signup'
          ? {
              fullName: fullName.trim(),
              phone: cleanPhone,
              password,
              referralCode: referralCode.trim() || undefined,
            }
          : {
              phone: cleanPhone,
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify(body),
      });

      const rawText = await res.text();
      let payload: {
        token?: string;
        supabaseSession?: { access_token: string; refresh_token: string } | null;
        user?: Profile;
        referralMessage?: string | null;
        error?: string;
        code?: string;
      } = {};
      let parsedAsJson = false;
      if (rawText) {
        try {
          const parsed = JSON.parse(rawText) as unknown;
          if (parsed && typeof parsed === 'object') {
            payload = parsed as typeof payload;
            parsedAsJson = true;
          }
        } catch {
          parsedAsJson = false;
        }
      }

      if (!res.ok || !payload.token || !payload.user) {
        if (payload.code === 'USER_NOT_FOUND') {
          setAuthMode('signup');
          setStatusMessage({
            text: 'هذا الرقم غير مسجل بعد. اكتب اسمك واضغط «إنشاء الحساب والدخول» لتدخل فوراً.',
            tone: 'info',
          });
        } else if (payload.code === 'PHONE_EXISTS') {
          setAuthMode('login');
          setStatusMessage({
            text: 'رقم الهاتف مسجل بالفعل. اضغط «تسجيل الدخول» بكلمة المرور.',
            tone: 'info',
          });
        } else if (payload.error) {
          setStatusMessage({
            text: payload.error,
            tone: 'error',
          });
        } else if (!parsedAsJson) {
          setStatusMessage({
            text: `تعذر إتمام الطلب من الخادم (رمز ${res.status}). تأكد من اتصال المنصة بالخادم وحاول مرة أخرى.`,
            tone: 'error',
          });
        } else {
          setStatusMessage({
            text: 'تعذر إتمام العملية، حاول مرة أخرى.',
            tone: 'error',
          });
        }
        return;
      }

      if (authMode === 'signup') {
        try {
          localStorage.removeItem('zad_pending_ref');
        } catch {
          // Ignore storage error
        }
      }

      await onMemberAuthenticated(
        {
          id: payload.user.id,
          email: payload.user.email,
          phone: payload.user.phone ?? cleanPhone,
        },
        payload.user,
        payload.token,
        payload.supabaseSession ?? null,
        payload.referralMessage ?? null
      );
    } catch {
      setStatusMessage({
        text: 'تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleAdminSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = adminPasscode.trim();
    if (!trimmed) {
      setStatusMessage({
        text: 'يرجى إدخال رمز مرور الأدمن.',
        tone: 'error',
      });
      return;
    }

    setBusy(true);
    setStatusMessage(null);

    try {
      const endpoint =
        adminStatus?.mode === 'unclaimed'
          ? '/api/admin/setup'
          : '/api/admin/login';

      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({ passcode: trimmed }),
      });

      const payload = (await res.json()) as { token?: string; error?: string };

      if (!res.ok || !payload.token) {
        setStatusMessage({
          text: payload.error || 'تعذر التحقق من رمز المرور.',
          tone: 'error',
        });
        return;
      }

      setAdminPasscode('');
      await onAdminAuthenticated(payload.token);
    } catch {
      setStatusMessage({
        text: 'تعذر الاتصال بالخادم للتحقق من رمز المرور.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  }

  const isFirstRunSetup = authType === 'admin' && adminStatus?.mode === 'unclaimed';

  return (
    <main className="relative min-h-[100dvh] w-full max-w-[480px] mx-auto px-5 pt-9 pb-8 flex flex-col items-center justify-between bg-[#080a0c] overflow-hidden sm:border-x sm:border-[#1a241e]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-44 left-1/2 -translate-x-1/2 w-[340px] h-[340px] rounded-full bg-[#1d7658]/25 blur-[95px]"
      />

      <div className="w-full flex flex-col items-center z-10">
        <div className="flex flex-col items-center gap-2.5 mb-7">
          <div className="w-16 h-16 rounded-[22px] grid place-items-center text-[#c9ad72] bg-gradient-to-br from-[#193d30] to-[#0f1915] border border-[#2f5b47] shadow-[0_14px_38px_rgba(0,0,0,0.55)]">
            <Moon size={28} />
          </div>
          <span className="text-[24px] font-extrabold tracking-wide text-[#f1f2ec]">
            زَادُ المُسْلِم
          </span>
          <small className="text-[12px] text-[#93a098]">نورٌ لقلبك في كل يوم</small>
        </div>

        <section className="w-full rounded-[26px] bg-gradient-to-b from-[#121a17] to-[#0c110f] border border-[#24322a] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#55c69a]">
            <Sparkles size={14} />
            <span>رحلتك الإيمانية تبدأ هنا</span>
          </div>

          <h1 className="text-[24px] font-bold text-[#f1f2ec] mt-3 mb-1">
            {authType === 'admin'
              ? isFirstRunSetup
                ? 'إعداد رمز مرور الأدمن'
                : 'دخول إدارة المنصة'
              : authMode === 'login'
              ? 'مرحباً بعودتك'
              : 'أنشئ حسابك الجديد'}
          </h1>
          <p className="text-[12px] text-[#93a098] mb-5">
            {authType === 'admin'
              ? isFirstRunSetup
                ? 'عيّن رمز المرور الخاص بالإدارة للمرة الأولى لحماية لوحة التحكم.'
                : 'أدخل رمز المرور المخصص لإدارة المحتوى والإشعارات.'
              : authMode === 'login'
              ? 'سجّل الدخول برقم الهاتف (11 رقماً) وكلمة المرور.'
              : 'أدخل اسمك ورقم هاتفك وكلمة المرور للدخول فوراً بدون كود تفعيل.'}
          </p>

          <div
            role="tablist"
            aria-label="نوع الحساب"
            className="grid grid-cols-2 p-1 bg-[#080d0b] border border-[#202c26] rounded-[14px] mb-4"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authType === 'member'}
              onClick={() => {
                setAuthType('member');
                setStatusMessage(null);
              }}
              className={`min-h-[44px] rounded-[10px] flex items-center justify-center gap-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                authType === 'member'
                  ? 'bg-[#1b3b2d] text-[#a7e6c4] shadow-[inset_0_0_0_1px_#315f49]'
                  : 'text-[#93a098] hover:text-[#d1dad4]'
              }`}
            >
              <UserRound size={15} />
              <span>عضو عادي</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={authType === 'admin'}
              onClick={() => {
                setAuthType('admin');
                setStatusMessage(null);
              }}
              className={`min-h-[44px] rounded-[10px] flex items-center justify-center gap-1.5 text-[12px] font-medium transition-colors whitespace-nowrap ${
                authType === 'admin'
                  ? 'bg-[#262115] text-[#e0c892] shadow-[inset_0_0_0_1px_#594a2a]'
                  : 'text-[#93a098] hover:text-[#d1dad4]'
              }`}
            >
              <ShieldCheck size={15} />
              <span>أدمن</span>
            </button>
          </div>

          {authType === 'admin' ? (
            <>
              <div className="flex items-start gap-2.5 bg-[#231f14] border border-[#4b4028] rounded-[13px] p-3 mb-4 text-[11px] leading-[1.75] text-[#e0c892]">
                <LockKeyhole size={16} className="shrink-0 mt-0.5 text-[#c9ad72]" />
                <span>
                  {isFirstRunSetup
                    ? 'لم يتم تعيين رمز مرور على الخادم بعد. أدخل رمز المرور الذي اخترته ليتم تشفيره وحفظه لمرة واحدة فقط.'
                    : 'يتم التحقق من رمز مرور الأدمن على الخادم بأمان، ولا يُسمح لأي عضو عادي بالوصول إلى لوحة الإدارة.'}
                </span>
              </div>

              {loadingStatus ? (
                <div className="py-8 flex items-center justify-center gap-2 text-[12px] text-[#93a098]">
                  <LoaderCircle size={17} className="animate-spin text-[#c9ad72]" />
                  <span>جاري التحقق من حالة الإدارة...</span>
                </div>
              ) : (
                <form onSubmit={handleAdminSubmit} className="space-y-4">
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1.5">
                      {isFirstRunSetup ? 'رمز مرور الأدمن الجديد' : 'رمز مرور الأدمن'}
                    </span>
                    <div className="relative">
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#c9ad72]">
                        <KeyRound size={16} />
                      </span>
                      <input
                        type={showPasscode ? 'text' : 'password'}
                        dir="ltr"
                        inputMode="numeric"
                        autoComplete="off"
                        value={adminPasscode}
                        onChange={(e) => setAdminPasscode(e.target.value)}
                        placeholder="•••••••"
                        className="w-full min-h-[48px] bg-[#080d0b] border border-[#493e26] rounded-[12px] pl-11 pr-10 text-center tracking-[0.25em] text-[15px] font-bold text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#c9ad72]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPasscode((prev) => !prev)}
                        aria-label={
                          showPasscode ? 'إخفاء رمز المرور' : 'إظهار رمز المرور'
                        }
                        className="absolute left-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] grid place-items-center text-[#839187] hover:text-[#f1f2ec]"
                      >
                        {showPasscode ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#8d6e2f] to-[#c9ad72] text-[#080a0c] text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_10px_26px_rgba(201,173,114,0.2)] active:scale-[0.99] transition-transform disabled:opacity-60"
                  >
                    {busy && <LoaderCircle size={17} className="animate-spin" />}
                    <span>
                      {isFirstRunSetup
                        ? 'حفظ رمز المرور والدخول للإدارة'
                        : 'دخول لوحة الإدارة'}
                    </span>
                    <ChevronLeft size={18} />
                  </button>
                </form>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 p-1 bg-[#080d0b] border border-[#1d2822] rounded-[12px] mb-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setStatusMessage(null);
                  }}
                  className={`min-h-[38px] rounded-[9px] text-[11px] font-semibold transition-colors ${
                    authMode === 'login'
                      ? 'bg-[#173226] text-[#9de6c0] shadow-[inset_0_0_0_1px_#2d5944]'
                      : 'text-[#89978f] hover:text-[#d1dad4]'
                  }`}
                >
                  تسجيل الدخول
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signup');
                    setStatusMessage(null);
                  }}
                  className={`min-h-[38px] rounded-[9px] text-[11px] font-semibold transition-colors ${
                    authMode === 'signup'
                      ? 'bg-[#173226] text-[#9de6c0] shadow-[inset_0_0_0_1px_#2d5944]'
                      : 'text-[#89978f] hover:text-[#d1dad4]'
                  }`}
                >
                  إنشاء حساب جديد
                </button>
              </div>

              <form onSubmit={handleMemberSubmit} className="space-y-3.5">
                {authMode === 'signup' && (
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1.5">الاسم</span>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="اكتب اسمك الكريم"
                      className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3.5 text-[13px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>
                )}

                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">رقم الهاتف (11 رقماً بالإنجليزية)</span>
                  <div className="relative">
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#55c69a]">
                      <Phone size={15} />
                    </span>
                    <input
                      type="tel"
                      dir="ltr"
                      inputMode="numeric"
                      maxLength={11}
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => handlePhoneChange(e.target.value)}
                      placeholder="01012345678"
                      className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] rounded-[12px] pl-12 pr-10 text-[13px] tracking-wider text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a]"
                    />
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-[#75857c] tabular-nums">
                      {phone.length}/11
                    </span>
                  </div>
                  <small className="block text-[10px] text-[#7b8b82] mt-1">
                    يبدأ بـ 010 أو 011 أو 012 أو 015
                  </small>
                </label>

                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">كلمة المرور</span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      dir="ltr"
                      autoComplete={
                        authMode === 'login' ? 'current-password' : 'new-password'
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] rounded-[12px] pl-11 pr-3.5 text-[13px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={
                        showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'
                      }
                      className="absolute left-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] grid place-items-center text-[#839187] hover:text-[#f1f2ec]"
                    >
                      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>

                {authMode === 'signup' && (
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="flex items-center gap-1.5">
                        <Gift size={13} className="text-[#c9ad72]" />
                        <span>كود دعوة صديق (اختياري)</span>
                      </span>
                      <span className="text-[10px] text-[#c9ad72]">+٢٥ نقطة لك</span>
                    </span>
                    <input
                      type="text"
                      dir="ltr"
                      maxLength={24}
                      value={referralCode}
                      onChange={(e) =>
                        setReferralCode(
                          e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                        )
                      }
                      placeholder="مثال: ZAD123ABC"
                      className="w-full min-h-[42px] bg-[#080d0b] border border-[#2c3324] rounded-[12px] px-3.5 text-[12px] tracking-wider text-[#f0d89d] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#c9ad72]"
                    />
                  </label>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_10px_26px_rgba(29,118,88,0.28)] active:scale-[0.99] transition-transform disabled:opacity-60"
                >
                  {busy && <LoaderCircle size={17} className="animate-spin" />}
                  <span>
                    {authMode === 'login'
                      ? 'تسجيل الدخول'
                      : 'إنشاء الحساب والدخول'}
                  </span>
                  <ChevronLeft size={18} />
                </button>
              </form>

              <p className="text-center text-[12px] text-[#93a098] mt-4">
                {authMode === 'login' ? 'ليس لديك حساب؟' : 'لديك حساب بالفعل؟'}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode(authMode === 'login' ? 'signup' : 'login');
                    setStatusMessage(null);
                  }}
                  className="text-[#55c69a] font-bold hover:underline px-1 py-1"
                >
                  {authMode === 'login' ? 'أنشئ حساباً' : 'سجّل الدخول'}
                </button>
              </p>
            </>
          )}

          {statusMessage && (
            <p
              className={`mt-4 text-[11px] leading-[1.8] rounded-[11px] px-3 py-2.5 border ${
                statusMessage.tone === 'error'
                  ? 'bg-[#2a1517] border-[#5f2b2f] text-[#f0a5a5]'
                  : statusMessage.tone === 'success'
                  ? 'bg-[#122b20] border-[#275943] text-[#9de6c0]'
                  : 'bg-[#1d1a11] border-[#443a21] text-[#e0c892]'
              }`}
            >
              {statusMessage.text}
            </p>
          )}
        </section>
      </div>

      <p className="text-[11px] text-[#6d7a72] mt-6 z-10">
        © زاد المسلم — رفيق يومك إلى الخير
      </p>
    </main>
  );
};
