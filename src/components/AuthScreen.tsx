import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Moon,
  Phone,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { Profile, UserRole } from '../types';

interface AuthScreenProps {
  onMemberAuthenticated: (
    user: { id: string; email: string; phone?: string },
    profile: Profile | null,
    memberToken?: string | null
  ) => void;
  onAdminAuthenticated: (token: string) => void;
  onDemoMemberLogin: () => void;
}

interface AdminStatus {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
}

function normalizePhone(raw: string): string {
  const converted = raw
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return converted.replace(/[\s\-().]/g, '').trim();
}

function isValidPhone(phone: string): boolean {
  return /^\+?\d{8,15}$/.test(phone);
}

function phoneToInternalEmail(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  return `p${digits}@phone.zadalmuslim.app`;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onMemberAuthenticated,
  onAdminAuthenticated,
  onDemoMemberLogin,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authType, setAuthType] = useState<UserRole>('member');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [adminPasscode, setAdminPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);
  const [adminStatus, setAdminStatus] = useState<AdminStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [quickAction, setQuickAction] = useState<'register' | 'login' | null>(
    null
  );
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    tone: 'info' | 'error' | 'success';
  } | null>(null);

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

  async function registerLocalMember(normalizedPhone: string, rawPassword: string) {
    const res = await fetch('/api/member/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: normalizedPhone,
        password: rawPassword,
      }),
    });
    const payload = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: Profile;
      error?: string;
      code?: string;
    };

    if (!res.ok || !payload.token || !payload.user) {
      if (payload.code === 'PHONE_EXISTS') {
        setQuickAction('login');
        setStatusMessage({
          text: 'رقم الهاتف مسجل بالفعل. يمكنك تسجيل الدخول مباشرة بكلمة المرور.',
          tone: 'info',
        });
      } else {
        setStatusMessage({
          text: payload.error || 'تعذر إنشاء الحساب.',
          tone: 'error',
        });
      }
      return;
    }

    setQuickAction(null);
    onMemberAuthenticated(
      {
        id: payload.user.id,
        email: payload.user.email,
        phone: payload.user.phone ?? normalizedPhone,
      },
      payload.user,
      payload.token
    );
  }

  async function loginLocalMember(normalizedPhone: string, rawPassword: string) {
    const res = await fetch('/api/member/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: normalizedPhone, password: rawPassword }),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      token?: string;
      user?: Profile;
      error?: string;
      code?: string;
    };

    if (!res.ok || !payload.token || !payload.user) {
      if (payload.code === 'USER_NOT_FOUND') {
        setQuickAction('register');
        setStatusMessage({
          text: 'رقم الهاتف غير مسجل بعد. اضغط بالأسفل لإنشاء الحساب والدخول فوراً.',
          tone: 'info',
        });
      } else {
        setStatusMessage({
          text: payload.error || 'تعذر تسجيل الدخول.',
          tone: 'error',
        });
      }
      return;
    }

    setQuickAction(null);
    onMemberAuthenticated(
      {
        id: payload.user.id,
        email: payload.user.email,
        phone: payload.user.phone ?? normalizedPhone,
      },
      payload.user,
      payload.token
    );
  }

  async function handleQuickAction() {
    const normalizedPhone = normalizePhone(phone);
    if (!isValidPhone(normalizedPhone)) {
      setStatusMessage({
        text: 'يرجى إدخال رقم هاتف صحيح (من 8 إلى 15 رقماً).',
        tone: 'error',
      });
      return;
    }
    if (password.length < 6) {
      setStatusMessage({
        text: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.',
        tone: 'error',
      });
      return;
    }

    setBusy(true);
    setStatusMessage(null);
    try {
      if (quickAction === 'register') {
        await registerLocalMember(normalizedPhone, password);
      } else if (quickAction === 'login') {
        await loginLocalMember(normalizedPhone, password);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleMemberSubmit(e: React.FormEvent) {
    e.preventDefault();
    setQuickAction(null);

    const normalizedPhone = normalizePhone(phone);
    if (!isValidPhone(normalizedPhone)) {
      setStatusMessage({
        text: 'يرجى إدخال رقم هاتف صحيح (من 8 إلى 15 رقماً).',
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
      if (!isSupabaseConfigured || !supabase) {
        if (authMode === 'signup') {
          await registerLocalMember(normalizedPhone, password);
        } else {
          await loginLocalMember(normalizedPhone, password);
        }
        return;
      }

      const isEndpointError = (msg?: string) => {
        if (!msg) return false;
        const lower = msg.toLowerCase();
        return (
          lower.includes('invalid path') ||
          lower.includes('failed to fetch') ||
          lower.includes('networkerror') ||
          lower.includes('unexpected token') ||
          lower.includes('invalid api key')
        );
      };

      const internalEmail = phoneToInternalEmail(normalizedPhone);

      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: internalEmail,
          password,
          options: {
            data: {
              phone: normalizedPhone,
            },
          },
        });

        if (error) {
          if (isEndpointError(error.message)) {
            await registerLocalMember(normalizedPhone, password);
            return;
          }
          if (error.message.toLowerCase().includes('already registered')) {
            setQuickAction('login');
            setStatusMessage({
              text: 'رقم الهاتف مسجل بالفعل. يمكنك تسجيل الدخول مباشرة.',
              tone: 'info',
            });
            setAuthMode('login');
          } else {
            setStatusMessage({ text: error.message, tone: 'error' });
          }
          return;
        }

        if (data.session && data.user) {
          const { data: profileData } = await supabase
            .from('profiles')
            .select('id, email, phone, full_name, role')
            .eq('id', data.user.id)
            .maybeSingle();

          onMemberAuthenticated(
            {
              id: data.user.id,
              email: data.user.email ?? internalEmail,
              phone: normalizedPhone,
            },
            (profileData as Profile | null) ?? {
              id: data.user.id,
              email: data.user.email ?? internalEmail,
              phone: normalizedPhone,
              full_name: null,
              role: 'member',
            },
            null
          );
          return;
        }

        const instantRes = await fetch('/api/member/supabase-signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: normalizedPhone,
            password,
          }),
        });

        if (instantRes.ok) {
          const { data: loginData } = await supabase.auth.signInWithPassword({
            email: internalEmail,
            password,
          });
          if (loginData.user) {
            onMemberAuthenticated(
              {
                id: loginData.user.id,
                email: loginData.user.email ?? internalEmail,
                phone: normalizedPhone,
              },
              {
                id: loginData.user.id,
                email: loginData.user.email ?? internalEmail,
                phone: normalizedPhone,
                full_name: null,
                role: 'member',
              },
              null
            );
            return;
          }
        }

        // Fallback to server-backed member registration if Supabase requires email confirmation and service key is absent
        await registerLocalMember(normalizedPhone, password);
        return;
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: internalEmail,
          password,
        });

        if (error || !data.user) {
          if (isEndpointError(error?.message)) {
            await loginLocalMember(normalizedPhone, password);
            return;
          }
          setStatusMessage({
            text: 'رقم الهاتف أو كلمة المرور غير صحيحة. إذا لم تنشئ حساباً بعد، اختر «أنشئ حساباً».',
            tone: 'error',
          });
          return;
        }

        const { data: profileData } = await supabase
          .from('profiles')
          .select('id, email, phone, full_name, role')
          .eq('id', data.user.id)
          .maybeSingle();

        onMemberAuthenticated(
          {
            id: data.user.id,
            email: data.user.email ?? internalEmail,
            phone:
              (profileData as Profile | null)?.phone || normalizedPhone,
          },
          (profileData as Profile | null) ?? null,
          null
        );
      }
    } catch {
      try {
        if (authMode === 'signup') {
          await registerLocalMember(normalizedPhone, password);
        } else {
          await loginLocalMember(normalizedPhone, password);
        }
      } catch {
        setStatusMessage({
          text: 'تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.',
          tone: 'error',
        });
      }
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
        headers: { 'Content-Type': 'application/json' },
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
      onAdminAuthenticated(payload.token);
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
              : 'سجّل برقم هاتفك وكلمة المرور للدخول مباشرة.'}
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
                setQuickAction(null);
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
                setQuickAction(null);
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
              <form onSubmit={handleMemberSubmit} className="space-y-3.5">
                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">رقم الهاتف</span>
                  <div className="relative">
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#55c69a]">
                      <Phone size={15} />
                    </span>
                    <input
                      type="tel"
                      dir="ltr"
                      inputMode="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setQuickAction(null);
                      }}
                      placeholder="01012345678"
                      className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] rounded-[12px] pl-3.5 pr-10 text-[13px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a]"
                    />
                  </div>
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

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_10px_26px_rgba(29,118,88,0.28)] active:scale-[0.99] transition-transform disabled:opacity-60"
                >
                  {busy && <LoaderCircle size={17} className="animate-spin" />}
                  <span>
                    {authMode === 'login' ? 'تسجيل الدخول' : 'إنشاء الحساب'}
                  </span>
                  <ChevronLeft size={18} />
                </button>
              </form>

              {quickAction && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleQuickAction}
                  className="w-full min-h-[46px] mt-3 rounded-[12px] border border-[#32664b] bg-[#163125] text-[#a5e1bd] text-[12px] font-bold flex items-center justify-center gap-2"
                >
                  <span>
                    {quickAction === 'register'
                      ? 'إنشاء حساب جديد بهذا الرقم والدخول فوراً'
                      : 'تسجيل الدخول بهذا الرقم فوراً'}
                  </span>
                  <ChevronLeft size={16} />
                </button>
              )}

              <p className="text-center text-[12px] text-[#93a098] mt-4">
                {authMode === 'login' ? 'ليس لديك حساب؟' : 'لديك حساب بالفعل؟'}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode(authMode === 'login' ? 'signup' : 'login');
                    setStatusMessage(null);
                    setQuickAction(null);
                  }}
                  className="text-[#55c69a] font-bold hover:underline px-1 py-1"
                >
                  {authMode === 'login' ? 'أنشئ حساباً' : 'سجّل الدخول'}
                </button>
              </p>

              {!isSupabaseConfigured && (
                <div className="mt-4 pt-3.5 border-t border-[#1e2a23]">
                  <button
                    type="button"
                    onClick={onDemoMemberLogin}
                    className="w-full min-h-[44px] rounded-[11px] border border-[#2a3b32] bg-[#131b18] text-[#9eb0a5] text-[11px] font-medium flex items-center justify-center gap-1.5 hover:text-[#f1f2ec]"
                  >
                    <UserRound size={14} />
                    <span>تصفح كزائر بدون حساب</span>
                  </button>
                </div>
              )}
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
