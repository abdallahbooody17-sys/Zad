import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BellOff,
  BellRing,
  BookOpen,
  CheckCircle2,
  Clock,
  Compass,
  Globe,
  HeartHandshake,
  LoaderCircle,
  LocateFixed,
  MapPin,
  MoonStar,
  RefreshCw,
  Send,
  Sparkles,
  Sun,
} from 'lucide-react';
import { CustomSelectSheet, type SelectSheetOption } from './CustomSelectSheet';
import { toArabicDigits } from './quran/QuranUtils';
import {
  ISLAMIC_CALCULATION_METHOD_OPTIONS,
  ISLAMIC_TIMEZONE_OPTIONS,
  type EgyptCityItem,
  type IslamicPrayerSlotKey,
  type IslamicReminderCategory,
  type IslamicReminderPreferences,
  type IslamicReminderStateResponse,
} from '../types';

interface IslamicRemindersViewProps {
  supported: boolean;
  isIOSNeedsInstall: boolean;
  permission: NotificationPermission;
  isSubscribed: boolean;
  currentEndpoint: string | null;
  pushBusy: boolean;
  onEnablePush: () => Promise<{ ok: boolean; message: string }>;
  getAuthHeaders: () => Promise<Record<string, string>>;
  onNotifyToast: (msg: string) => void;
  onBack: () => void;
}

const INTERVAL_OPTIONS: SelectSheetOption[] = [
  { value: '2', label: 'كل ساعتين', subtitle: 'تذكير مكثف خلال اليوم' },
  { value: '3', label: 'كل ٣ ساعات', subtitle: 'تذكير متوازن' },
  { value: '4', label: 'كل ٤ ساعات (افتراضي)', subtitle: 'موصى به طوال اليوم' },
  { value: '6', label: 'كل ٦ ساعات', subtitle: '٤ مرات تقريباً في اليوم' },
  { value: '8', label: 'كل ٨ ساعات', subtitle: 'صباحاً ومساءً' },
];

const PRAYER_ITEMS: Array<{
  key: IslamicPrayerSlotKey;
  prefField:
    | 'fajr_enabled'
    | 'dhuhr_enabled'
    | 'asr_enabled'
    | 'maghrib_enabled'
    | 'isha_enabled';
  label: string;
}> = [
  { key: 'fajr', prefField: 'fajr_enabled', label: 'الفجر' },
  { key: 'dhuhr', prefField: 'dhuhr_enabled', label: 'الظهر' },
  { key: 'asr', prefField: 'asr_enabled', label: 'العصر' },
  { key: 'maghrib', prefField: 'maghrib_enabled', label: 'المغرب' },
  { key: 'isha', prefField: 'isha_enabled', label: 'العشاء' },
];

const CATEGORY_LABELS: Record<IslamicReminderCategory | 'test', string> = {
  morning_adhkar: 'أذكار الصباح',
  evening_adhkar: 'أذكار المساء',
  daily_quran: 'ورد القرآن اليومي',
  salawat: 'الصلاة على النبي ﷺ',
  istighfar: 'الاستغفار والأذكار',
  five_prayers: 'مواقيت الصلاة',
  test: 'إشعار تجريبي',
};

function format12hArabic(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr || 0);
  const m = Number(mStr || 0);
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toArabicDigits(String(h12).padStart(2, '0'))}:${toArabicDigits(
    String(m).padStart(2, '0')
  )} ${suffix}`;
}

export function IslamicRemindersView({
  supported,
  isIOSNeedsInstall,
  permission,
  isSubscribed,
  currentEndpoint,
  pushBusy,
  onEnablePush,
  getAuthHeaders,
  onNotifyToast,
  onBack,
}: IslamicRemindersViewProps) {
  const [state, setState] = useState<IslamicReminderStateResponse | null>(null);
  const [cities, setCities] = useState<EgyptCityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [locatingGps, setLocatingGps] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setError(null);
    try {
      const auth = await getAuthHeaders();
      const [stateRes, citiesRes] = await Promise.all([
        fetch('/api/islamic-reminders/state', {
          credentials: 'same-origin',
          headers: auth,
          cache: 'no-store',
        }),
        fetch('/api/prayer-times/cities').catch(() => null),
      ]);

      if (citiesRes?.ok) {
        const citiesJson = (await citiesRes.json()) as { cities?: EgyptCityItem[] };
        if (Array.isArray(citiesJson.cities)) {
          setCities(citiesJson.cities);
        }
      }

      const data = (await stateRes.json().catch(() => ({}))) as
        | IslamicReminderStateResponse
        | { error?: string };

      if (!stateRes.ok || !('preferences' in data)) {
        setError(
          ('error' in data && data.error) ||
            'تعذر تحميل إعدادات التذكيرات الإسلامية.'
        );
        return;
      }

      setState(data);
    } catch {
      setError('تعذر الاتصال بالخادم أثناء تحميل التذكيرات الإسلامية.');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  const patchPreferences = useCallback(
    async (
      patch: Partial<IslamicReminderPreferences>,
      successToast?: string
    ) => {
      if (!state) return;
      const previous = state;
      const optimisticPrefs: IslamicReminderPreferences = {
        ...state.preferences,
        ...patch,
      };
      setState({ ...state, preferences: optimisticPrefs });
      setSaving(true);
      setError(null);

      try {
        const auth = await getAuthHeaders();
        const res = await fetch('/api/islamic-reminders/preferences', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...auth,
          },
          body: JSON.stringify(patch),
        });
        const data = (await res.json().catch(() => ({}))) as
          | IslamicReminderStateResponse
          | { error?: string };
        if (!res.ok || !('preferences' in data)) {
          setState(previous);
          const msg =
            ('error' in data && data.error) ||
            'تعذر حفظ إعدادات التذكيرات الإسلامية.';
          setError(msg);
          onNotifyToast(msg);
          return;
        }
        setState(data);
        if (successToast) {
          onNotifyToast(successToast);
        }
      } catch {
        setState(previous);
        onNotifyToast('حدث خطأ أثناء حفظ الإعدادات.');
      } finally {
        setSaving(false);
      }
    },
    [state, getAuthHeaders, onNotifyToast]
  );

  async function handleEnablePermissionsClick() {
    const res = await onEnablePush();
    onNotifyToast(res.message);
    if (res.ok) {
      if (state && !state.preferences.master_enabled) {
        await patchPreferences({ master_enabled: true });
      } else {
        await loadState();
      }
    }
  }

  async function handleSendTestNotification() {
    setTesting(true);
    try {
      const auth = await getAuthHeaders();
      const res = await fetch('/api/islamic-reminders/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...auth,
        },
        body: JSON.stringify({
          endpoint: currentEndpoint,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        devicesSent?: number;
        error?: string;
        errorMessage?: string | null;
      };
      if (!res.ok || !data.ok) {
        onNotifyToast(
          data.error ||
            data.errorMessage ||
            'تأكد من تفعيل إذن الإشعارات والاشتراك على جهازك أولاً.'
        );
        return;
      }
      onNotifyToast('تم إرسال إشعار اختبار التذكيرات الإسلامية إلى جهازك.');
      await loadState();
    } catch {
      onNotifyToast('تعذر إرسال الإشعار التجريبي حالياً.');
    } finally {
      setTesting(false);
    }
  }

  async function handleUseGpsLocation() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotifyToast('المتصفح لا يدعم تحديد الموقع الجغرافي.');
      return;
    }
    setLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const tz =
          Intl.DateTimeFormat().resolvedOptions().timeZone ||
          state?.preferences.timezone ||
          'Africa/Cairo';
        await patchPreferences(
          {
            city_key: null,
            city_name: 'موقعي الجغرافي (GPS)',
            latitude: Number(pos.coords.latitude.toFixed(4)),
            longitude: Number(pos.coords.longitude.toFixed(4)),
            timezone: tz,
          },
          'تم تحديث موقعك ومواقيت الصلاة بنجاح.'
        );
        setLocatingGps(false);
      },
      () => {
        setLocatingGps(false);
        onNotifyToast('تعذر الوصول للموقع. يمكنك اختيار أقرب مدينة من القائمة.');
      },
      { enableHighAccuracy: false, timeout: 9000 }
    );
  }

  const cityOptions = useMemo<SelectSheetOption[]>(() => {
    const base = cities.map((c) => ({
      value: c.key,
      label: `${c.name}، ${c.country}`,
      subtitle: c.timezone,
    }));
    if (state?.preferences && !state.preferences.city_key) {
      return [
        {
          value: '__gps__',
          label: state.preferences.city_name || 'موقعي الجغرافي (GPS)',
          subtitle: `${state.preferences.latitude.toFixed(2)}, ${state.preferences.longitude.toFixed(2)}`,
        },
        ...base,
      ];
    }
    return base;
  }, [cities, state]);

  const timezoneOptions = useMemo<SelectSheetOption[]>(() => {
    const list = ISLAMIC_TIMEZONE_OPTIONS.map((t) => ({
      value: t.value,
      label: t.labelAr,
    }));
    const currentTz = state?.preferences.timezone;
    if (currentTz && !list.some((item) => item.value === currentTz)) {
      list.unshift({ value: currentTz, label: currentTz });
    }
    return list;
  }, [state?.preferences.timezone]);

  const methodOptions = useMemo<SelectSheetOption[]>(
    () =>
      ISLAMIC_CALCULATION_METHOD_OPTIONS.map((m) => ({
        value: String(m.id),
        label: m.nameAr,
      })),
    []
  );

  if (loading && !state) {
    return (
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#223029] bg-[#101613] text-[#c7d3cb] grid place-items-center"
            aria-label="العودة"
          >
            <ArrowRight size={18} />
          </button>
          <div>
            <span className="text-[11px] text-[#c9ad72] font-semibold">
              جدولة إيمانية تلقائية مستقلة
            </span>
            <h1 className="text-[20px] font-bold text-[#f1f2ec]">
              التذكيرات الإسلامية
            </h1>
          </div>
        </div>
        <div className="min-h-[240px] rounded-[20px] border border-[#202c26] bg-[#0f1612] flex flex-col items-center justify-center gap-2">
          <LoaderCircle size={24} className="animate-spin text-[#55c69a]" />
          <span className="text-[12px] text-[#9eb0a5]">
            جاري تحميل التذكيرات ومواقيت الصلاة...
          </span>
        </div>
      </section>
    );
  }

  const prefs = state?.preferences;
  const prayerTimes = state?.prayerTimes;
  const masterActive = Boolean(prefs?.master_enabled);

  return (
    <section className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="العودة"
            className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#223029] bg-[#101613] text-[#c7d3cb] grid place-items-center shrink-0"
          >
            <ArrowRight size={18} />
          </button>
          <div className="min-w-0">
            <span className="text-[11px] text-[#c9ad72] font-semibold block">
              نظام مستقل عبر الخادم وWeb Push
            </span>
            <h1 className="text-[20px] font-bold text-[#f1f2ec] truncate">
              التذكيرات الإسلامية
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadState()}
          aria-label="تحديث"
          className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#223029] bg-[#101613] text-[#9eb0a5] hover:text-[#f1f2ec] grid place-items-center shrink-0"
        >
          <RefreshCw size={16} className={saving ? 'animate-spin text-[#55c69a]' : ''} />
        </button>
      </div>

      {error && (
        <div className="rounded-[16px] border border-[#4e2d30] bg-[#1b1113] p-3.5 text-[12px] text-[#f0a5a5]">
          {error}
        </div>
      )}

      {/* 1. Browser Permission & Push Subscription Status Card */}
      <div className="rounded-[22px] border border-[#2a4d3b] bg-gradient-to-b from-[#13261d] to-[#0d1411] p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span
              className={`w-11 h-11 rounded-[14px] grid place-items-center shrink-0 ${
                isSubscribed && permission === 'granted'
                  ? 'bg-[#1d4532] text-[#55c69a] border border-[#367255]'
                  : 'bg-[#272011] text-[#c9ad72] border border-[#564726]'
              }`}
            >
              {isSubscribed && permission === 'granted' ? (
                <BellRing size={20} />
              ) : (
                <BellOff size={20} />
              )}
            </span>
            <div className="min-w-0">
              <b className="block text-[14px] text-[#f1f2ec]">
                {!supported
                  ? 'المتصفح لا يدعم إشعارات الخلفية'
                  : permission === 'denied'
                  ? 'إذن الإشعارات مرفوض في المتصفح'
                  : isSubscribed
                  ? 'إشعارات الجهاز مفعّلة وتعمل حتى عند إغلاق الموقع'
                  : 'فعّل إذن الإشعارات لاستلام التذكيرات تلقائياً'}
              </b>
              <p className="text-[11px] text-[#9eb2a6] mt-1 leading-[1.6]">
                حالة الإذن:{' '}
                <strong className="text-[#dce8e0]">
                  {permission === 'granted'
                    ? 'مسموح'
                    : permission === 'denied'
                    ? 'محظور'
                    : 'بانتظار موافقتك'}
                </strong>{' '}
                · الأجهزة المربوطة بحسابك:{' '}
                <strong className="text-[#c9ad72] tabular-nums">
                  {toArabicDigits(state?.activeDevicesCount ?? 0)}
                </strong>
              </p>
            </div>
          </div>
        </div>

        {isIOSNeedsInstall && (
          <p className="text-[11px] text-[#e7cf98] leading-[1.7] border-t border-white/[0.07] pt-2.5">
            على أجهزة iPhone و iPad: اضغط زر المشاركة ثم «إضافة إلى الشاشة الرئيسية» وافتح التطبيق من الشاشة الرئيسية لتفعيل Web Push.
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {!isSubscribed && supported && permission !== 'denied' && (
            <button
              type="button"
              disabled={pushBusy}
              onClick={() => void handleEnablePermissionsClick()}
              className="min-h-[46px] px-4 rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2"
            >
              {pushBusy ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <BellRing size={16} />
              )}
              <span>تفعيل إذن الإشعارات</span>
            </button>
          )}

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleSendTestNotification()}
            className="min-h-[46px] px-4 rounded-[13px] border border-[#564726] bg-[#1c170e] hover:border-[#c9ad72] text-[#f0d89d] text-[13px] font-bold flex items-center justify-center gap-2"
          >
            {testing ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <Send size={15} />
            )}
            <span>اختبار الإشعارات</span>
          </button>
        </div>
      </div>

      {/* 2. Master Toggle */}
      {prefs && (
        <div className="rounded-[20px] border border-[#223029] bg-[#101613] p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <b className="block text-[14px] text-[#f1f2ec]">
              تفعيل التذكيرات الإسلامية التلقائية
            </b>
            <small className="block text-[11px] text-[#93a098] mt-0.5 leading-[1.6]">
              عند التفعيل تُجدول التذكيرات الـ ٦ وتُرسل تلقائياً حسب منطقتك الزمنية
            </small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={masterActive}
            disabled={saving}
            onClick={() =>
              void patchPreferences(
                { master_enabled: !masterActive },
                !masterActive
                  ? 'تم تفعيل جميع التذكيرات الإسلامية.'
                  : 'تم إيقاف التذكيرات التلقائية مؤقتاً.'
              )
            }
            className={`relative shrink-0 w-14 h-8 rounded-full transition-colors border ${
              masterActive
                ? 'bg-[#257857] border-[#4ca981]'
                : 'bg-[#1a221e] border-[#2e3b34]'
            }`}
          >
            <span
              className={`absolute top-1 w-5.5 h-5.5 rounded-full bg-white transition-transform ${
                masterActive ? 'right-1' : 'left-1'
              }`}
            />
          </button>
        </div>
      )}

      {/* 3. Location, Timezone & Dynamic Prayer Times */}
      {prefs && (
        <div className="rounded-[22px] border border-[#2c3a31] bg-[#0e1411] p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-[11px] text-[#c9ad72] font-semibold">
                حساب المواقيت حسب موقعك
              </span>
              <h2 className="text-[15px] font-bold text-[#f1f2ec]">
                الموقع والمنطقة الزمنية وطريقة الحساب
              </h2>
            </div>
            {state?.localClock && (
              <span className="text-[11px] text-[#9eb0a5] tabular-nums whitespace-nowrap">
                {toArabicDigits(state.localClock.hhmm)}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            <div className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <CustomSelectSheet
                  value={prefs.city_key || '__gps__'}
                  options={cityOptions}
                  title="اختر مدينتك لحساب مواقيت الصلاة"
                  subtitle="تُحدَّث المواقيت والتذكيرات تلقائياً بمجرد تغيير المدينة"
                  icon={<MapPin size={15} />}
                  onChange={(val) => {
                    if (val === '__gps__') return;
                    void patchPreferences(
                      { city_key: val },
                      'تم تحديث المدينة ومواقيت الصلاة.'
                    );
                  }}
                />
              </div>
              <button
                type="button"
                disabled={locatingGps || saving}
                onClick={() => void handleUseGpsLocation()}
                title="تحديد موقعي بالـ GPS"
                aria-label="تحديد موقعي بالـ GPS"
                className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#294939] bg-[#13241c] text-[#55c69a] grid place-items-center shrink-0"
              >
                {locatingGps ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <LocateFixed size={16} />
                )}
              </button>
            </div>

            <CustomSelectSheet
              value={prefs.timezone}
              options={timezoneOptions}
              title="المنطقة الزمنية (Timezone)"
              subtitle="تُرسل جميع التذكيرات وفق توقيتك المحلي الدقيق"
              icon={<Globe size={15} />}
              onChange={(tz) =>
                void patchPreferences(
                  { timezone: tz },
                  'تم تحديث المنطقة الزمنية وتحديث جدول اليوم.'
                )
              }
            />

            <CustomSelectSheet
              value={String(prefs.calculation_method)}
              options={methodOptions}
              title="طريقة حساب مواقيت الصلاة"
              subtitle="تُستخدم لحساب أوقات الفجر والظهر والعصر والمغرب والعشاء"
              icon={<Compass size={15} />}
              onChange={(methodId) =>
                void patchPreferences(
                  { calculation_method: Number(methodId) },
                  'تم تحديث طريقة الحساب وإعادة حساب المواقيت.'
                )
              }
            />
          </div>

          {prayerTimes && (
            <div className="pt-2 border-t border-white/[0.07] space-y-2">
              <div className="flex items-center justify-between text-[11px] text-[#9eb0a5]">
                <span>مواقيت اليوم · {prayerTimes.cityName}</span>
                <span className="text-[#c9ad72] truncate max-w-[55%]">
                  {prayerTimes.methodNameAr}
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {PRAYER_ITEMS.map((item) => {
                  const hhmm = prayerTimes[item.key];
                  return (
                    <div
                      key={item.key}
                      className="rounded-[11px] bg-[#121a16] px-1.5 py-2 text-center"
                    >
                      <span className="block text-[10px] text-[#9ab0a2]">
                        {item.label}
                      </span>
                      <b className="block text-[11px] font-bold text-[#f1f2ec] mt-0.5 tabular-nums whitespace-nowrap">
                        {format12hArabic(hhmm)}
                      </b>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 4. The 6 Independent Reminder Controls */}
      {prefs && (
        <div
          className={`space-y-3 transition-opacity ${
            masterActive ? 'opacity-100' : 'opacity-60'
          }`}
        >
          <div className="px-1">
            <span className="text-[11px] text-[#55c69a] font-semibold">
              ٦ أنواع مفعلة افتراضياً
            </span>
            <h2 className="text-[16px] font-bold text-[#f1f2ec]">
              تخصيص أوقات التذكيرات
            </h2>
          </div>

          {/* 1. Morning Adhkar */}
          <ReminderTimeRow
            icon={<Sun size={18} />}
            title="أذكار الصباح يومياً"
            subtitle="تذكير يومي لقراءة أذكار الصباح والتحصين"
            enabled={prefs.morning_adhkar_enabled}
            timeValue={prefs.morning_adhkar_time}
            disabled={saving}
            onToggle={() =>
              void patchPreferences({
                morning_adhkar_enabled: !prefs.morning_adhkar_enabled,
              })
            }
            onTimeChange={(val) =>
              void patchPreferences(
                { morning_adhkar_time: val },
                'تم حفظ وقت أذكار الصباح.'
              )
            }
          />

          {/* 2. Evening Adhkar */}
          <ReminderTimeRow
            icon={<MoonStar size={18} />}
            title="أذكار المساء يومياً"
            subtitle="تذكير يومي لقراءة أذكار المساء للسكينة والحفظ"
            enabled={prefs.evening_adhkar_enabled}
            timeValue={prefs.evening_adhkar_time}
            disabled={saving}
            onToggle={() =>
              void patchPreferences({
                evening_adhkar_enabled: !prefs.evening_adhkar_enabled,
              })
            }
            onTimeChange={(val) =>
              void patchPreferences(
                { evening_adhkar_time: val },
                'تم حفظ وقت أذكار المساء.'
              )
            }
          />

          {/* 3. Daily Quran */}
          <ReminderTimeRow
            icon={<BookOpen size={18} />}
            title="ورد القرآن اليومي"
            subtitle="تذكير يومي لتلاوة وردك من المصحف الشريف"
            enabled={prefs.daily_quran_enabled}
            timeValue={prefs.daily_quran_time}
            disabled={saving}
            onToggle={() =>
              void patchPreferences({
                daily_quran_enabled: !prefs.daily_quran_enabled,
              })
            }
            onTimeChange={(val) =>
              void patchPreferences(
                { daily_quran_time: val },
                'تم حفظ وقت ورد القرآن اليومي.'
              )
            }
          />

          {/* 4. Salawat Every 4 Hours */}
          <ReminderIntervalRow
            icon={<Sparkles size={18} />}
            title="الصلاة على النبي ﷺ"
            subtitle={`إرسال تلقائي كل ${toArabicDigits(prefs.salawat_interval_hours)} ساعات بدءاً من ${format12hArabic(prefs.salawat_start_time)}`}
            enabled={prefs.salawat_enabled}
            startTime={prefs.salawat_start_time}
            intervalHours={prefs.salawat_interval_hours}
            disabled={saving}
            onToggle={() =>
              void patchPreferences({ salawat_enabled: !prefs.salawat_enabled })
            }
            onStartTimeChange={(val) =>
              void patchPreferences(
                { salawat_start_time: val },
                'تم تحديث بداية دورة الصلاة على النبي ﷺ.'
              )
            }
            onIntervalChange={(hours) =>
              void patchPreferences(
                { salawat_interval_hours: hours },
                'تم تحديث فترة تكرار الصلاة على النبي ﷺ.'
              )
            }
          />

          {/* 5. Istighfar Every 4 Hours */}
          <ReminderIntervalRow
            icon={<HeartHandshake size={18} />}
            title="الاستغفار والأذكار"
            subtitle={`إرسال تلقائي كل ${toArabicDigits(prefs.istighfar_interval_hours)} ساعات بدءاً من ${format12hArabic(prefs.istighfar_start_time)}`}
            enabled={prefs.istighfar_enabled}
            startTime={prefs.istighfar_start_time}
            intervalHours={prefs.istighfar_interval_hours}
            disabled={saving}
            onToggle={() =>
              void patchPreferences({
                istighfar_enabled: !prefs.istighfar_enabled,
              })
            }
            onStartTimeChange={(val) =>
              void patchPreferences(
                { istighfar_start_time: val },
                'تم تحديث بداية دورة الاستغفار.'
              )
            }
            onIntervalChange={(hours) =>
              void patchPreferences(
                { istighfar_interval_hours: hours },
                'تم تحديث فترة تكرار الاستغفار.'
              )
            }
          />

          {/* 6. Five Daily Prayers */}
          <div className="rounded-[20px] border border-[#223029] bg-[#101613] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
                  <Clock size={18} />
                </span>
                <div className="min-w-0">
                  <b className="block text-[13px] font-bold text-[#f1f2ec]">
                    تذكيرات الصلوات الخمس تلقائياً
                  </b>
                  <small className="block text-[11px] text-[#93a098] mt-0.5">
                    تُرسل تلقائياً وقت كل صلاة حسب موقعك وطريقة الحساب المختارة
                  </small>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.prayers_enabled}
                disabled={saving}
                onClick={() =>
                  void patchPreferences({
                    prayers_enabled: !prefs.prayers_enabled,
                  })
                }
                className={`relative shrink-0 w-12 h-7 rounded-full transition-colors border ${
                  prefs.prayers_enabled
                    ? 'bg-[#257857] border-[#4ca981]'
                    : 'bg-[#1a221e] border-[#2e3b34]'
                }`}
              >
                <span
                  className={`absolute top-1 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                    prefs.prayers_enabled ? 'right-1' : 'left-1'
                  }`}
                />
              </button>
            </div>

            {prefs.prayers_enabled && (
              <div className="divide-y divide-white/[0.06] border-t border-white/[0.06] pt-1">
                {PRAYER_ITEMS.map((p) => {
                  const isOn = prefs[p.prefField];
                  const prayerHHMM = prayerTimes?.[p.key];
                  return (
                    <div
                      key={p.key}
                      className="min-h-[48px] py-2 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2 text-[12px]">
                        <span className="font-semibold text-[#eef3ee]">
                          صلاة {p.label}
                        </span>
                        {prayerHHMM && (
                          <>
                            <span className="text-[#56645c]">·</span>
                            <span className="text-[#c9ad72] tabular-nums">
                              {format12hArabic(prayerHHMM)}
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isOn}
                        disabled={saving}
                        onClick={() =>
                          void patchPreferences({ [p.prefField]: !isOn })
                        }
                        className={`relative shrink-0 w-11 h-6.5 rounded-full transition-colors border ${
                          isOn
                            ? 'bg-[#257857] border-[#4ca981]'
                            : 'bg-[#1a221e] border-[#2e3b34]'
                        }`}
                      >
                        <span
                          className={`absolute top-0.5 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
                            isOn ? 'right-0.5' : 'left-0.5'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. Today's Schedule & Delivery Log */}
      {state && (state.todayJobs.length > 0 || state.recentLogs.length > 0) && (
        <div className="rounded-[20px] border border-[#1f2c25] bg-[#0c120f] p-4 space-y-3">
          <div>
            <span className="text-[11px] text-[#c9ad72] font-semibold">
              المتابعة اليومية
            </span>
            <h2 className="text-[15px] font-bold text-[#f1f2ec]">
              جدول اليوم وسجل الإرسال
            </h2>
          </div>

          {state.todayJobs.length > 0 && (
            <div className="divide-y divide-white/[0.06]">
              {state.todayJobs.slice(0, 12).map((job) => (
                <div
                  key={job.id}
                  className="py-2.5 flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <b className="block text-[#e7eee9] truncate">{job.title}</b>
                    <span className="text-[#8d9f94] tabular-nums">
                      {CATEGORY_LABELS[job.reminder_type]} ·{' '}
                      {format12hArabic(job.scheduled_hhmm)}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 font-semibold whitespace-nowrap ${
                      job.status === 'sent'
                        ? 'text-[#55c69a]'
                        : job.status === 'skipped'
                        ? 'text-[#9aa69f]'
                        : 'text-[#c9ad72]'
                    }`}
                  >
                    {job.status === 'sent'
                      ? 'تم الإرسال'
                      : job.status === 'skipped'
                      ? 'فات موعده'
                      : 'مجدول'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {state.recentLogs.length > 0 && (
            <div className="pt-2 border-t border-white/[0.07] space-y-2">
              <span className="block text-[11px] font-semibold text-[#9eb2a6]">
                آخر التذكيرات المرسلة
              </span>
              <div className="divide-y divide-white/[0.06]">
                {state.recentLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="py-2 flex items-start justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <span className="flex items-center gap-1.5 text-[#eef3ee] font-medium">
                        <CheckCircle2
                          size={13}
                          className="text-[#55c69a] shrink-0"
                        />
                        <span className="truncate">{log.title}</span>
                      </span>
                      <span className="block text-[10px] text-[#7f8e84] mt-0.5 tabular-nums">
                        {CATEGORY_LABELS[log.reminder_type]} ·{' '}
                        {new Date(log.sent_at).toLocaleString('ar-EG', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                    </div>
                    <span className="shrink-0 text-[10px] text-[#c9ad72] tabular-nums">
                      {toArabicDigits(log.devices_sent)}/{toArabicDigits(log.devices_targeted)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

interface ReminderTimeRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  enabled: boolean;
  timeValue: string;
  disabled: boolean;
  onToggle: () => void;
  onTimeChange: (nextTime: string) => void;
}

function ReminderTimeRow({
  icon,
  title,
  subtitle,
  enabled,
  timeValue,
  disabled,
  onToggle,
  onTimeChange,
}: ReminderTimeRowProps) {
  return (
    <div className="rounded-[20px] border border-[#223029] bg-[#101613] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
            {icon}
          </span>
          <div className="min-w-0">
            <b className="block text-[13px] font-bold text-[#f1f2ec]">
              {title}
            </b>
            <small className="block text-[11px] text-[#93a098] mt-0.5">
              {subtitle}
            </small>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={disabled}
          onClick={onToggle}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors border ${
            enabled
              ? 'bg-[#257857] border-[#4ca981]'
              : 'bg-[#1a221e] border-[#2e3b34]'
          }`}
        >
          <span
            className={`absolute top-1 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
              enabled ? 'right-1' : 'left-1'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
          <span className="text-[11px] text-[#a9bab0]">وقت الإرسال اليومي</span>
          <input
            type="time"
            value={timeValue}
            disabled={disabled}
            onChange={(e) => {
              if (e.target.value) onTimeChange(e.target.value);
            }}
            className="min-h-[40px] px-3 rounded-[10px] border border-[#283a31] bg-[#0a100d] text-[#f1f2ec] text-[12px] tabular-nums focus:outline-none focus:border-[#55c69a]"
          />
        </div>
      )}
    </div>
  );
}

interface ReminderIntervalRowProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  enabled: boolean;
  startTime: string;
  intervalHours: number;
  disabled: boolean;
  onToggle: () => void;
  onStartTimeChange: (nextTime: string) => void;
  onIntervalChange: (nextHours: number) => void;
}

function ReminderIntervalRow({
  icon,
  title,
  subtitle,
  enabled,
  startTime,
  intervalHours,
  disabled,
  onToggle,
  onStartTimeChange,
  onIntervalChange,
}: ReminderIntervalRowProps) {
  return (
    <div className="rounded-[20px] border border-[#223029] bg-[#101613] p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
            {icon}
          </span>
          <div className="min-w-0">
            <b className="block text-[13px] font-bold text-[#f1f2ec]">
              {title}
            </b>
            <small className="block text-[11px] text-[#93a098] mt-0.5">
              {subtitle}
            </small>
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={disabled}
          onClick={onToggle}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors border ${
            enabled
              ? 'bg-[#257857] border-[#4ca981]'
              : 'bg-[#1a221e] border-[#2e3b34]'
          }`}
        >
          <span
            className={`absolute top-1 w-4.5 h-4.5 rounded-full bg-white transition-transform ${
              enabled ? 'right-1' : 'left-1'
            }`}
          />
        </button>
      </div>

      {enabled && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-white/[0.06]">
          <CustomSelectSheet
            value={String(intervalHours)}
            options={INTERVAL_OPTIONS}
            title={`تكرار تذكير ${title}`}
            onChange={(val) => onIntervalChange(Number(val))}
          />
          <div className="flex items-center justify-between gap-2 rounded-[12px] border border-[#24342b] bg-[#0c1310] px-3 min-h-[42px]">
            <span className="text-[11px] text-[#a9bab0]">يبدأ من</span>
            <input
              type="time"
              value={startTime}
              disabled={disabled}
              onChange={(e) => {
                if (e.target.value) onStartTimeChange(e.target.value);
              }}
              className="bg-transparent text-[#f1f2ec] text-[12px] tabular-nums focus:outline-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}
