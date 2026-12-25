import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  LoaderCircle,
  Moon,
  ShieldCheck,
  User,
  UserRound,
  X,
} from 'lucide-react';
import { AvatarCropModal } from './AvatarCropModal';
import { CountryPhoneFields } from './CountryPhoneFields';
import { PWAInstallButton } from './PWAInstallButton';
import type { Profile, UserRole } from '../types';
import {
  DEFAULT_COUNTRY_CODE,
  detectDeviceTimezone,
  findCountryByTimezone,
  normalizeAndValidatePhone,
} from '../utils/worldCountries';

interface AuthScreenProps {
  onMemberAuthenticated: (
    user: { id: string; email: string; phone?: string },
    profile: Profile | null,
    memberToken?: string | null,
    supabaseSession?: { access_token: string; refresh_token: string } | null,
    referralMessage?: string | null
  ) => Promise<void> | void;
  onGuestAuthenticated: (
    user: { id: string; email: string },
    profile: Profile,
    guestToken: string
  ) => Promise<void> | void;
  onAdminAuthenticated: (token: string) => Promise<void> | void;
}

interface AdminStatus {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onMemberAuthenticated,
  onGuestAuthenticated,
  onAdminAuthenticated,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authType, setAuthType] = useState<UserRole>('member');
  const [fullName, setFullName] = useState('');
  const [timezone, setTimezone] = useState<string>(() => detectDeviceTimezone());
  const [countryCode, setCountryCode] = useState<string>(() => {
    const detected = findCountryByTimezone(detectDeviceTimezone());
    return detected?.code || DEFAULT_COUNTRY_CODE;
  });
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [guestBusy, setGuestBusy] = useState(false);
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const [referralCode, setReferralCode] = useState('');
  const [showReferralInput, setShowReferralInput] = useState(false);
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
      const urlRef = params
        .get('ref')
        ?.trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      if (urlRef && urlRef.length >= 4) {
        setReferralCode(urlRef);
        setShowReferralInput(true);
        setAuthMode('signup');
        localStorage.setItem('zad_pending_ref', urlRef);
        return;
      }
      const savedRef = localStorage.getItem('zad_pending_ref')?.trim().toUpperCase();
      if (savedRef) {
        setReferralCode(savedRef);
        setShowReferralInput(true);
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
    setPhone(raw);
    if (statusMessage) {
      setStatusMessage(null);
    }
  }

  async function handleEnterAsGuest() {
    if (busy || guestBusy) return;
    setGuestBusy(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/guest/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          countryCode,
          timezone,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        token?: string;
        user?: Profile;
        error?: string;
      };
      if (!res.ok || !payload.token || !payload.user) {
        setStatusMessage({
          text: payload.error || 'تعذر بدء جلسة الزائر حالياً، حاول مرة أخرى.',
          tone: 'error',
        });
        return;
      }
      await onGuestAuthenticated(
        { id: payload.user.id, email: payload.user.email },
        payload.user,
        payload.token
      );
    } catch {
      setStatusMessage({
        text: 'تعذر الاتصال بالخادم لبدء جلسة الزائر.',
        tone: 'error',
      });
    } finally {
      setGuestBusy(false);
    }
  }

  function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMessage(null);
    setPendingAvatarFile(file);
  }

  async function handleMemberSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (authMode === 'signup' && fullName.trim().length < 2) {
      setStatusMessage({
        text: 'يرجى كتابة اسمك (حرفين على الأقل).',
        tone: 'error',
      });
      return;
    }

    const phoneCheck = normalizeAndValidatePhone(phone, countryCode);
    if (!phoneCheck.ok) {
      setStatusMessage({
        text: phoneCheck.error || 'يرجى إدخال رقم هاتف صحيح.',
        tone: 'error',
      });
      return;
    }
    const cleanPhone = phoneCheck.canonicalPhone;

    if (!password) {
      setStatusMessage({
        text: 'يرجى إدخال كلمة المرور.',
        tone: 'error',
      });
      return;
    }

    if (authMode === 'signup' && password.length < 6) {
      setStatusMessage({
        text: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.',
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
              countryCode: phoneCheck.countryCode,
              timezone,
              password,
              avatarDataUrl: avatarDataUrl || undefined,
              referralCode: referralCode.trim() || undefined,
            }
          : {
              phone: cleanPhone,
              countryCode: phoneCheck.countryCode,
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
            text: 'هذا الرقم غير مسجل بعد. اكتب اسمك واضغط «إنشاء الحساب والدخول».',
            tone: 'info',
          });
        } else if (payload.code === 'PHONE_EXISTS') {
          setAuthMode('login');
          setStatusMessage({
            text: 'هذا الرقم مسجل بالفعل. سجّل الدخول بكلمة المرور.',
            tone: 'info',
          });
        } else if (payload.error) {
          setStatusMessage({
            text: payload.error,
            tone: 'error',
          });
        } else if (!parsedAsJson) {
          setStatusMessage({
            text: `تعذر إتمام الطلب من الخادم (رمز ${res.status}). حاول مرة أخرى.`,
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
        text: 'يرجى إدخال رمز مرور الإدارة.',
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
    <main className="relative min-h-[100dvh] w-full max-w-[480px] mx-auto px-5 pt-10 pb-8 flex flex-col items-center justify-between bg-[#080a0c] overflow-hidden sm:border-x sm:border-[#1a241e]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-44 left-1/2 -translate-x-1/2 w-[340px] h-[340px] rounded-full bg-[#1d7658]/20 blur-[95px]"
      />

      <div className="w-full flex flex-col items-center z-10">
        {/* Clean Brand Header */}
        <div className="flex flex-col items-center gap-2 mb-7">
          <div className="w-16 h-16 rounded-[22px] grid place-items-center text-[#c9ad72] bg-gradient-to-br from-[#193d30] to-[#0f1915] border border-[#2f5b47] shadow-[0_14px_38px_rgba(0,0,0,0.55)]">
            <Moon size={28} />
          </div>
          <h1 className="text-[24px] font-extrabold tracking-wide text-[#f1f2ec] mt-1">
            زَادُ المُسْلِم
          </h1>
          <p className="text-[12px] text-[#93a098]">نورٌ لقلبك في كل يوم</p>
        </div>

        <section className="w-full rounded-[24px] bg-gradient-to-b from-[#121a17] to-[#0c110f] border border-[#24322a] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.6)]">
          {authType === 'admin' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#e0c892]">
                  <ShieldCheck size={18} />
                  <h2 className="text-[17px] font-bold">
                    {isFirstRunSetup ? 'إعداد رمز الإدارة' : 'دخول الإدارة'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAuthType('member');
                    setStatusMessage(null);
                  }}
                  className="min-h-[36px] px-2.5 text-[11px] font-semibold text-[#9eb0a5] hover:text-[#f1f2ec] flex items-center gap-1"
                >
                  <ChevronRight size={14} />
                  <span>عودة</span>
                </button>
              </div>

              {loadingStatus ? (
                <div className="py-8 flex items-center justify-center gap-2 text-[12px] text-[#93a098]">
                  <LoaderCircle size={17} className="animate-spin text-[#c9ad72]" />
                  <span>جاري التحقق...</span>
                </div>
              ) : (
                <form onSubmit={handleAdminSubmit} className="space-y-4">
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1.5">
                      {isFirstRunSetup ? 'رمز مرور الإدارة الجديد' : 'رمز مرور الإدارة'}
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
                    className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#8d6e2f] to-[#c9ad72] text-[#080a0c] text-[13px] font-bold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-60"
                  >
                    {busy && <LoaderCircle size={17} className="animate-spin" />}
                    <span>
                      {isFirstRunSetup ? 'حفظ والدخول للإدارة' : 'دخول الإدارة'}
                    </span>
                    <ChevronLeft size={18} />
                  </button>
                </form>
              )}
            </div>
          ) : (
            <>
              {/* Single Clean Mode Switcher */}
              <div className="grid grid-cols-2 p-1 bg-[#080d0b] border border-[#1d2822] rounded-[14px] mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setStatusMessage(null);
                  }}
                  className={`min-h-[42px] rounded-[10px] text-[12px] font-bold transition-colors ${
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
                  className={`min-h-[42px] rounded-[10px] text-[12px] font-bold transition-colors ${
                    authMode === 'signup'
                      ? 'bg-[#173226] text-[#9de6c0] shadow-[inset_0_0_0_1px_#2d5944]'
                      : 'text-[#89978f] hover:text-[#d1dad4]'
                  }`}
                >
                  حساب جديد
                </button>
              </div>

              <form onSubmit={handleMemberSubmit} className="space-y-4">
                {authMode === 'signup' && (
                  <>
                    <div className="flex flex-col items-center gap-2 pt-0.5 pb-1">
                      <input
                        ref={avatarInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleAvatarChange(e)}
                        className="hidden"
                      />
                      <div className="relative">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => avatarInputRef.current?.click()}
                          aria-label={
                            avatarDataUrl
                              ? 'تغيير الصورة الشخصية'
                              : 'إضافة صورة شخصية'
                          }
                          className={`w-20 h-20 rounded-full grid place-items-center overflow-hidden transition-colors active:scale-[0.98] disabled:opacity-60 ${
                            avatarDataUrl
                              ? 'border-2 border-[#55c69a]/80 shadow-[0_10px_26px_rgba(0,0,0,0.45)]'
                              : 'bg-[#080d0b] border-2 border-dashed border-[#2d4a3b] hover:border-[#55c69a] text-[#7c9487]'
                          }`}
                        >
                          {avatarDataUrl ? (
                            <img
                              src={avatarDataUrl}
                              alt="الصورة الشخصية"
                              className="w-full h-full rounded-full object-cover"
                            />
                          ) : (
                            <User size={28} />
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => avatarInputRef.current?.click()}
                          aria-label="اختيار صورة"
                          className="absolute -bottom-0.5 -left-0.5 w-7 h-7 rounded-full bg-[#247656] border-2 border-[#0e1512] text-white grid place-items-center shadow-md"
                        >
                          <Camera size={13} />
                        </button>

                        {avatarDataUrl && (
                          <button
                            type="button"
                            onClick={() => setAvatarDataUrl(null)}
                            aria-label="إزالة الصورة الشخصية"
                            className="absolute -top-0.5 -right-0.5 w-6 h-6 rounded-full bg-[#2a1618] border border-[#5f2b2f] text-[#f0a5a5] grid place-items-center shadow-md"
                          >
                            <X size={12} />
                          </button>
                        )}
                      </div>
                      <span className="text-[11px] text-[#8ea095]">
                        {avatarDataUrl
                          ? 'تم قص وضبط الصورة الشخصية'
                          : 'إضافة صورة شخصية (اختياري)'}
                      </span>
                    </div>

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
                  </>
                )}

                <CountryPhoneFields
                  countryCode={countryCode}
                  onCountryChange={(c) => {
                    setCountryCode(c.code);
                    if (!c.timezones.some((t) => t.value === timezone)) {
                      setTimezone(c.timezones[0]?.value || 'Africa/Cairo');
                    }
                    if (statusMessage) setStatusMessage(null);
                  }}
                  phone={phone}
                  onPhoneChange={handlePhoneChange}
                  timezone={timezone}
                  onTimezoneChange={setTimezone}
                  showTimezonePicker={authMode === 'signup'}
                  disabled={busy || guestBusy}
                />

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
                  <div>
                    {!showReferralInput ? (
                      <button
                        type="button"
                        onClick={() => setShowReferralInput(true)}
                        className="text-[11px] text-[#c9ad72] hover:underline flex items-center gap-1.5 py-1"
                      >
                        <Gift size={13} />
                        <span>هل لديك كود دعوة من صديق؟</span>
                      </button>
                    ) : (
                      <label className="block text-[11px] text-[#c9d1cb]">
                        <span className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="flex items-center gap-1.5">
                            <Gift size={13} className="text-[#c9ad72]" />
                            <span>كود الدعوة (اختياري)</span>
                          </span>
                          <span className="text-[10px] text-[#c9ad72]">+٢٥ نقطة</span>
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
                          placeholder="ZAD123ABC"
                          className="w-full min-h-[44px] bg-[#080d0b] border border-[#2c3324] rounded-[12px] px-3.5 text-[12px] tracking-wider text-[#f0d89d] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#c9ad72]"
                        />
                      </label>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy || guestBusy}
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

                <div className="pt-1 flex items-center gap-3">
                  <span className="h-px flex-1 bg-[#1f2c25]" />
                  <span className="text-[11px] text-[#75867c]">أو</span>
                  <span className="h-px flex-1 bg-[#1f2c25]" />
                </div>

                <button
                  type="button"
                  disabled={busy || guestBusy}
                  onClick={() => void handleEnterAsGuest()}
                  className="w-full min-h-[46px] rounded-[13px] border border-[#32463b] bg-[#0f1713] hover:border-[#55c69a]/60 text-[#d7e2db] text-[13px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-colors disabled:opacity-60"
                >
                  {guestBusy ? (
                    <LoaderCircle size={16} className="animate-spin text-[#c9ad72]" />
                  ) : (
                    <UserRound size={16} className="text-[#c9ad72]" />
                  )}
                  <span>الدخول كزائر</span>
                </button>
              </form>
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

        {authType === 'member' && (
          <button
            type="button"
            onClick={() => {
              setAuthType('admin');
              setStatusMessage(null);
            }}
            className="mt-4 min-h-[38px] px-3 text-[11px] text-[#8ea095] hover:text-[#c9ad72] flex items-center gap-1.5 transition-colors"
          >
            <ShieldCheck size={13} />
            <span>دخول الإدارة</span>
          </button>
        )}

        <div className="mt-4 w-full">
          <PWAInstallButton />
        </div>
      </div>

      <p className="text-[11px] text-[#6d7a72] mt-6 z-10">
        © زاد المسلم — رفيق يومك إلى الخير
      </p>

      <AvatarCropModal
        file={pendingAvatarFile}
        onCancel={() => setPendingAvatarFile(null)}
        onConfirm={(croppedDataUrl) => {
          setAvatarDataUrl(croppedDataUrl);
          setPendingAvatarFile(null);
        }}
      />
    </main>
  );
};
