import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  LoaderCircle,
  Smartphone,
} from 'lucide-react';
import type { PushPreferences } from '../types';

interface NotificationSettingsViewProps {
  supported: boolean;
  isIOSNeedsInstall: boolean;
  permission: NotificationPermission;
  vapidConfigured: boolean | null;
  isSubscribed: boolean;
  preferences: PushPreferences;
  busy: boolean;
  error: string | null;
  onEnable: () => Promise<{ ok: boolean; message: string }>;
  onDisable: () => Promise<{ ok: boolean; message: string }>;
  onUpdatePreferences: (next: PushPreferences) => Promise<boolean>;
  onNotifyToast: (msg: string) => void;
  onBack?: () => void;
}

export const NotificationSettingsView: React.FC<
  NotificationSettingsViewProps
> = ({
  supported,
  isIOSNeedsInstall,
  permission,
  vapidConfigured,
  isSubscribed,
  preferences,
  busy,
  error,
  onEnable,
  onDisable,
  onUpdatePreferences,
  onNotifyToast,
  onBack,
}) => {
  async function handleToggleMain() {
    if (isSubscribed) {
      const res = await onDisable();
      onNotifyToast(res.message);
    } else {
      const res = await onEnable();
      onNotifyToast(res.message);
    }
  }

  async function handleTogglePref(key: keyof PushPreferences) {
    const next: PushPreferences = {
      ...preferences,
      [key]: !preferences[key],
    };
    const ok = await onUpdatePreferences(next);
    if (ok) {
      onNotifyToast('تم تحديث تفضيلات الإشعارات.');
    } else {
      onNotifyToast('تعذر حفظ التفضيلات على الخادم.');
    }
  }

  const preferenceRows: Array<{
    key: keyof PushPreferences;
    title: string;
    subtitle: string;
  }> = [
    {
      key: 'dailyReminders',
      title: 'التذكيرات اليومية التلقائية',
      subtitle: 'استقبال التذكيرات اليومية المجدولة من الإدارة',
    },
    {
      key: 'adhkar',
      title: 'أذكار الصباح والمساء',
      subtitle: 'تنبيهات أذكار التحصين اليومية',
    },
    {
      key: 'quranAndHadith',
      title: 'آية قرآنية وحديث صحيح',
      subtitle: 'إشعارات الآيات والأحاديث النبوية الصحيحة',
    },
    {
      key: 'salawatAndIstighfar',
      title: 'الصلاة على النبي ﷺ والاستغفار',
      subtitle: 'تذكيرات الإكثار من الصلاة على النبي ﷺ والاستغفار',
    },
    {
      key: 'prayers',
      title: 'صلاة الفجر والصلوات الخمس',
      subtitle: 'تذكير للمحافظة على الصلوات الخمس في أوقاتها',
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="text-[11px] text-[#55c69a] font-semibold">
            تحكّم كامل بالتنبيهات
          </span>
          <h2 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
            إعدادات الإشعارات
          </h2>
        </div>

        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="min-h-[40px] px-3 rounded-[12px] border border-[#24322b] bg-[#101613] text-[#c3d0c8] text-[12px] font-medium flex items-center gap-1.5"
          >
            <ArrowRight size={15} />
            <span>رجوع</span>
          </button>
        )}
      </div>

      {/* بطاقة الحالة الرئيسية والتفعيل/الإيقاف */}
      <div className="rounded-[20px] border border-[#274637] bg-gradient-to-b from-[#13221b] to-[#0d1310] p-4 space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-[14px] grid place-items-center shrink-0 border ${
              isSubscribed
                ? 'bg-[#1a3f2f] border-[#357054] text-[#55c69a]'
                : 'bg-[#161e1a] border-[#26352d] text-[#c9ad72]'
            }`}
          >
            {isSubscribed ? <BellRing size={20} /> : <Bell size={20} />}
          </div>
          <div className="min-w-0 flex-1">
            <b className="block text-[14px] font-bold text-[#f1f2ec]">
              {isSubscribed
                ? 'إشعارات الجهاز مفعّلة'
                : 'إشعارات الجهاز غير مفعّلة'}
            </b>
            <p className="text-[12px] text-[#9eb0a5] leading-[1.7] mt-1">
              {isSubscribed
                ? 'يصلك الآن كل إشعار فوري أو تذكير يومي على هذا الجهاز حتى عند إغلاق التطبيق.'
                : 'فعّل الإشعارات لتصلك الأذكار والآيات والأحاديث وتنبيهات الصلاة مباشرة على جهازك.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span
            className={`px-2.5 py-1 rounded-[8px] border ${
              permission === 'granted'
                ? 'border-[#2f5d47] bg-[#132920] text-[#83d2a7]'
                : permission === 'denied'
                ? 'border-[#5a2f33] bg-[#221214] text-[#e89898]'
                : 'border-[#4a3e25] bg-[#1b170e] text-[#d9bf83]'
            }`}
          >
            إذن المتصفح:{' '}
            {permission === 'granted'
              ? 'مسموح'
              : permission === 'denied'
              ? 'مرفوض'
              : 'بانتظار الموافقة'}
          </span>

          <span className="px-2.5 py-1 rounded-[8px] border border-[#223029] bg-[#0d1411] text-[#a9b7ae] flex items-center gap-1">
            <Smartphone size={12} />
            <span>{isSubscribed ? 'الجهاز مسجل' : 'الجهاز غير مسجل'}</span>
          </span>
        </div>

        {isIOSNeedsInstall && (
          <div className="rounded-[14px] border border-[#564625] bg-[#1c170d] p-3 text-[11px] text-[#e0c68c] leading-[1.8]">
            على أجهزة iPhone و iPad، تعمل إشعارات الويب فقط بعد إضافة الموقع إلى
            الشاشة الرئيسية عبر زر المشاركة في Safari ثم فتحه من الأيقونة.
          </div>
        )}

        {permission === 'denied' && (
          <div className="rounded-[14px] border border-[#5a2f33] bg-[#201214] p-3 text-[11px] text-[#e8a3a3] leading-[1.8] flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              قمت بحظر الإشعارات من المتصفح سابقاً. لتفعيلها، افتح إعدادات
              الموقع بجانب شريط العنوان في Chrome/Safari واسمح بـ «الإشعارات» ثم
              اضغط تفعيل.
            </span>
          </div>
        )}

        {vapidConfigured === false && (
          <div className="rounded-[14px] border border-[#564625] bg-[#1c170d] p-3 text-[11px] text-[#e0c68c] leading-[1.8]">
            مفاتيح VAPID غير مهيأة على الخادم بعد. راجع إعدادات متغيرات البيئة.
          </div>
        )}

        {error && (
          <div className="rounded-[14px] border border-[#5a2f33] bg-[#201214] p-3 text-[11px] text-[#e8a3a3]">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={busy || (!supported && !isSubscribed)}
          onClick={() => void handleToggleMain()}
          className={`w-full min-h-[48px] rounded-[14px] text-[13px] font-bold flex items-center justify-center gap-2 transition-colors ${
            isSubscribed
              ? 'border border-[#47292c] bg-[#1c1113] text-[#e79a9a] hover:bg-[#241517]'
              : 'bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white shadow-[0_8px_22px_rgba(29,118,88,0.28)]'
          } disabled:opacity-60`}
        >
          {busy ? (
            <LoaderCircle size={16} className="animate-spin" />
          ) : isSubscribed ? (
            <BellOff size={16} />
          ) : (
            <CheckCircle2 size={16} />
          )}
          <span>
            {isSubscribed ? 'إيقاف الإشعارات على هذا الجهاز' : 'تفعيل الإشعارات'}
          </span>
        </button>
      </div>

      {/* تفضيلات أنواع التذكيرات */}
      <div className="rounded-[20px] border border-[#202c26] bg-[#101613] p-4 space-y-3">
        <div>
          <h3 className="text-[14px] font-bold text-[#f1f2ec]">
            أنواع التذكيرات التي تود استلامها
          </h3>
          <p className="text-[11px] text-[#8d9b92] mt-0.5">
            اختر الفئات الإيمانية التي ترغب أن تصلك إشعاراتها على هذا الجهاز
          </p>
        </div>

        <div className="divide-y divide-[#1b2620]">
          {preferenceRows.map((item) => {
            const enabled = preferences[item.key];
            return (
              <div
                key={item.key}
                className="py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <b className="block text-[12px] font-semibold text-[#f1f2ec]">
                    {item.title}
                  </b>
                  <small className="block text-[11px] text-[#85938a] mt-0.5">
                    {item.subtitle}
                  </small>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={busy}
                  onClick={() => void handleTogglePref(item.key)}
                  className={`relative w-12 h-7 rounded-full transition-colors shrink-0 border ${
                    enabled
                      ? 'bg-[#237555] border-[#3ca77a]'
                      : 'bg-[#171f1b] border-[#293730]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      enabled ? 'right-1' : 'right-6 bg-[#8d9b92]'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
