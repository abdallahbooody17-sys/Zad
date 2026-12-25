import React, { useState } from 'react';
import { Eye, EyeOff, LoaderCircle, Sparkles, UserCheck } from 'lucide-react';
import { CountryPhoneFields } from './CountryPhoneFields';
import type { Profile } from '../types';
import {
  DEFAULT_COUNTRY_CODE,
  detectDeviceTimezone,
  findCountryByTimezone,
  normalizeAndValidatePhone,
} from '../utils/worldCountries';

interface GuestUpgradeCardProps {
  initialCountryCode?: string | null;
  initialTimezone?: string | null;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onUpgraded: (
    user: { id: string; email: string; phone?: string },
    profile: Profile,
    memberToken: string,
    supabaseSession: { access_token: string; refresh_token: string } | null
  ) => Promise<void> | void;
}

export const GuestUpgradeCard: React.FC<GuestUpgradeCardProps> = ({
  initialCountryCode,
  initialTimezone,
  getAuthHeaders,
  onUpgraded,
}) => {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [timezone, setTimezone] = useState<string>(
    () => initialTimezone || detectDeviceTimezone()
  );
  const [countryCode, setCountryCode] = useState<string>(() => {
    if (initialCountryCode) return initialCountryCode;
    return findCountryByTimezone(initialTimezone || detectDeviceTimezone())?.code || DEFAULT_COUNTRY_CODE;
  });
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);

    if (fullName.trim().length < 2) {
      setMessage('يرجى إدخال اسمك (حرفين على الأقل).');
      return;
    }
    const phoneCheck = normalizeAndValidatePhone(phone, countryCode);
    if (!phoneCheck.ok) {
      setMessage(phoneCheck.error || 'يرجى إدخال رقم هاتف صحيح.');
      return;
    }
    if (password.length < 6) {
      setMessage('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.');
      return;
    }

    setBusy(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/guest/convert', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phoneCheck.canonicalPhone,
          countryCode: phoneCheck.countryCode,
          timezone,
          password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        token?: string;
        user?: Profile;
        supabaseSession?: { access_token: string; refresh_token: string } | null;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setMessage(data.error || 'تعذر ترقية الحساب حالياً.');
        return;
      }
      await onUpgraded(
        {
          id: data.user.id,
          email: data.user.email,
          phone: data.user.phone ?? phoneCheck.canonicalPhone,
        },
        data.user,
        data.token,
        data.supabaseSession ?? null
      );
    } catch {
      setMessage('تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[20px] border border-[#4a3e23] bg-[#14120c] p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-[#e8cf97]">
            <Sparkles size={15} />
            <b className="text-[13px] font-bold">احفظ حسابك كعضو دائم</b>
          </div>
          <p className="text-[11px] leading-[1.7] text-[#a7b2aa]">
            تستطيع ترقية حساب الزائر إلى حساب دائم مع نقل جميع نقاطك وتقدمك في الاختبارات والقرآن تلقائياً دون أي تكرار.
          </p>
        </div>
      </div>

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#8d6e2f] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-2 active:scale-[0.99]"
        >
          <UserCheck size={16} />
          <span>ترقية إلى حساب عضو دائم</span>
        </button>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3 pt-1">
          <label className="block text-[11px] text-[#c9d1cb]">
            <span className="block mb-1.5">الاسم الكامل</span>
            <input
              type="text"
              required
              disabled={busy}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="اكتب اسمك الكريم"
              className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3.5 text-[13px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#c9ad72]"
            />
          </label>

          <CountryPhoneFields
            countryCode={countryCode}
            onCountryChange={(c) => {
              setCountryCode(c.code);
              if (!c.timezones.some((t) => t.value === timezone)) {
                setTimezone(c.timezones[0]?.value || 'Africa/Cairo');
              }
            }}
            phone={phone}
            onPhoneChange={(v) => {
              setPhone(v);
              if (message) setMessage(null);
            }}
            timezone={timezone}
            onTimezoneChange={setTimezone}
            showTimezonePicker
            disabled={busy}
          />

          <label className="block text-[11px] text-[#c9d1cb]">
            <span className="block mb-1.5">كلمة المرور</span>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                dir="ltr"
                disabled={busy}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] pl-11 pr-3.5 text-[13px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#c9ad72]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                className="absolute left-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] grid place-items-center text-[#839187] hover:text-[#f1f2ec]"
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {message && (
            <p className="text-[11px] leading-[1.7] rounded-[10px] px-3 py-2 border bg-[#2a1517] border-[#5f2b2f] text-[#f0a5a5]">
              {message}
            </p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {busy && <LoaderCircle size={15} className="animate-spin" />}
              <span>تأكيد الترقية ونقل النقاط</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setMessage(null);
              }}
              className="min-h-[44px] px-3.5 rounded-[12px] border border-[#2d3832] bg-[#0e1411] text-[#9eb0a5] text-[12px] font-semibold"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
