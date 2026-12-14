import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  ChevronDown,
  Clock,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  PRAYER_LABELS,
  PRAYER_ORDER,
  usePrayerTimes,
} from '../hooks/usePrayerTimes';
import { toArabicDigits } from './quran/QuranUtils';

function format12HourArabic(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h24 = Number(hStr || 0);
  const m = Number(mStr || 0);
  const suffix = h24 >= 12 ? 'م' : 'ص';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${toArabicDigits(String(h12).padStart(2, '0'))}:${toArabicDigits(
    String(m).padStart(2, '0')
  )} ${suffix}`;
}

interface PrayerAndDateBannerProps {
  onNotifyToast: (msg: string) => void;
  refreshSignal?: number;
}

export function PrayerAndDateBanner({
  onNotifyToast,
}: PrayerAndDateBannerProps) {
  const prayer = usePrayerTimes();
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [citySearch, setCitySearch] = useState('');

  useEffect(() => {
    if (!cityModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCityModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cityModalOpen]);

  const filteredCities = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    if (!q) return prayer.cities;
    return prayer.cities.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.country.toLowerCase().includes(q)
    );
  }, [prayer.cities, citySearch]);

  async function handleUseGps() {
    const res = await prayer.detectCurrentLocation();
    onNotifyToast(res.message);
  }

  const data = prayer.data;
  const next = prayer.nextPrayer;

  return (
    <section
      aria-label="التاريخ ومواقيت الصلاة"
      className="rounded-[22px] border border-[#2c3a31] bg-gradient-to-b from-[#111814] via-[#0d1310] to-[#0a0f0c] p-3.5 space-y-3 shadow-[0_12px_30px_rgba(0,0,0,0.38)]"
    >
      {/* 1. Compact Hijri + Gregorian Date & Location Header */}
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[#c9ad72]">
            <CalendarDays size={14} className="shrink-0" />
            <span className="text-[12px] font-bold text-[#f4ead5] truncate">
              {data
                ? `${data.hijri.weekdayAr}، ${toArabicDigits(data.hijri.day)} ${
                    data.hijri.monthAr
                  } ${toArabicDigits(data.hijri.year)} هـ`
                : 'جاري تحميل التاريخ...'}
            </span>
          </div>
          {data && (
            <p className="text-[10px] text-[#8da095] pr-5 tabular-nums">
              {toArabicDigits(data.gregorian.formatted)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCityModalOpen(true)}
            className="min-h-[34px] px-2.5 rounded-[10px] border border-[#25352c] bg-[#131b17] hover:border-[#c9ad72]/60 text-[10px] font-semibold text-[#d9e4dc] flex items-center gap-1 max-w-[140px]"
          >
            <MapPin size={12} className="text-[#c9ad72] shrink-0" />
            <span className="truncate">
              {data?.cityName || prayer.location.cityName}
            </span>
            <ChevronDown size={12} className="text-[#7e9186] shrink-0" />
          </button>

          <button
            type="button"
            disabled={prayer.locatingGps}
            onClick={() => void handleUseGps()}
            title="تحديد موقعي الحالي"
            aria-label="تحديد موقعي الحالي"
            className="min-w-[34px] min-h-[34px] rounded-[10px] border border-[#263f32] bg-[#13221b] text-[#55c69a] grid place-items-center"
          >
            {prayer.locatingGps ? (
              <LoaderCircle size={13} className="animate-spin" />
            ) : (
              <LocateFixed size={13} />
            )}
          </button>
        </div>
      </div>

      {/* 2. Next Prayer Highlight + Live Countdown */}
      {data && next && (
        <div className="rounded-[14px] border border-[#3a5547] bg-gradient-to-l from-[#142c21] to-[#101914] px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-[9px] bg-[#1b3f2f] text-[#55c69a] grid place-items-center shrink-0">
              <Clock size={14} />
            </span>
            <div className="min-w-0">
              <span className="block text-[10px] text-[#9ec4b0]">
                الصلاة القادمة {next.isTomorrow ? '(غداً)' : ''}
              </span>
              <b className="block text-[12px] font-bold text-[#f4ead5]">
                {next.label} • {format12HourArabic(next.timeHHMM)}
              </b>
            </div>
          </div>

          <div className="text-left shrink-0">
            <span className="block text-[9px] text-[#c9ad72] font-semibold">
              متبقي
            </span>
            <b
              dir="ltr"
              className="block text-[14px] font-bold text-[#83d2a7] tabular-nums tracking-wide"
            >
              {toArabicDigits(next.formattedCountdown)}
            </b>
          </div>
        </div>
      )}

      {/* 3. Prayer Times Compact Grid (Fajr -> Isha) */}
      {prayer.loading && !data ? (
        <div className="py-5 flex items-center justify-center gap-2 text-[#55c69a]">
          <LoaderCircle size={18} className="animate-spin" />
          <span className="text-[11px] text-[#95a69c]">
            جاري جلب مواقيت الصلاة الدقيقة...
          </span>
        </div>
      ) : prayer.error && !data ? (
        <div className="rounded-[12px] border border-[#4e2d30] bg-[#1d1214] p-3 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#eba0a0]">{prayer.error}</span>
          <button
            type="button"
            onClick={() => void prayer.refresh()}
            className="min-h-[34px] px-2.5 rounded-[9px] border border-[#c9ad72]/60 text-[11px] font-semibold text-[#f0d89d] flex items-center gap-1 shrink-0"
          >
            <RefreshCw size={12} />
            <span>تحديث</span>
          </button>
        </div>
      ) : (
        data && (
          <div className="grid grid-cols-3 gap-1.5">
            {PRAYER_ORDER.map((key) => {
              const isNext = next?.key === key && !next.isTomorrow;
              return (
                <div
                  key={key}
                  className={`rounded-[12px] border px-2 py-2 text-center transition-colors ${
                    isNext
                      ? 'border-[#c9ad72] bg-gradient-to-b from-[#262013] to-[#15130c] shadow-[0_0_0_1px_rgba(201,173,114,0.25)]'
                      : 'border-[#1d2822] bg-[#0e1411]'
                  }`}
                >
                  <span
                    className={`block text-[10px] font-semibold ${
                      isNext ? 'text-[#f0d89d]' : 'text-[#8ea095]'
                    }`}
                  >
                    {PRAYER_LABELS[key]}
                  </span>
                  <b
                    className={`block text-[12px] font-bold mt-0.5 tabular-nums ${
                      isNext ? 'text-[#55c69a]' : 'text-[#eef3ef]'
                    }`}
                  >
                    {format12HourArabic(data.timings[key])}
                  </b>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* Calculation Method Attribution */}
      {data && (
        <p className="text-[9px] text-[#708278] text-center">
          حسب {data.methodNameAr}
        </p>
      )}

      {/* City Selection Modal */}
      {cityModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setCityModalOpen(false)}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="اختيار المدينة لمواقيت الصلاة"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] max-h-[80dvh] flex flex-col rounded-t-[24px] sm:rounded-[22px] bg-[#0f1512] border border-[#2a3b31] p-4 space-y-3 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                  اختيار المدينة لمواقيت الصلاة
                </h3>
                <p className="text-[11px] text-[#8ea095]">
                  اختر محافظتك أو فعّل تحديد الموقع التلقائي
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCityModalOpen(false)}
                aria-label="إغلاق"
                className="min-w-[40px] min-h-[40px] rounded-[11px] border border-[#23322a] bg-[#131b17] text-[#9eb0a5] grid place-items-center"
              >
                <X size={16} />
              </button>
            </div>

            <button
              type="button"
              disabled={prayer.locatingGps}
              onClick={async () => {
                await handleUseGps();
                setCityModalOpen(false);
              }}
              className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-2"
            >
              {prayer.locatingGps ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <LocateFixed size={15} />
              )}
              <span>استخدام موقعي الجغرافي الحالي (GPS)</span>
            </button>

            <div className="flex items-center gap-2 bg-[#0a0f0c] border border-[#223029] rounded-[12px] px-3 h-11">
              <Search size={15} className="text-[#85948b] shrink-0" />
              <input
                value={citySearch}
                onChange={(e) => setCitySearch(e.target.value)}
                placeholder="ابحث باسم المدينة أو المحافظة..."
                className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f1f2ec] placeholder:text-[#66766d] focus:outline-none"
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
              {filteredCities.map((city) => {
                const selected =
                  prayer.location.mode === 'city' &&
                  prayer.location.cityKey === city.key;
                return (
                  <button
                    key={city.key}
                    type="button"
                    onClick={() => {
                      prayer.selectCity(city);
                      setCityModalOpen(false);
                      onNotifyToast(`تم اختيار مدينة ${city.name}.`);
                    }}
                    className={`w-full min-h-[44px] px-3.5 py-2 rounded-[12px] border text-right flex items-center justify-between gap-2 transition-colors ${
                      selected
                        ? 'bg-[#1a3a2b] border-[#55c69a] text-[#dbf3e3]'
                        : 'bg-[#131b17] border-[#212f27] text-[#e4ece7] hover:border-[#c9ad72]/60'
                    }`}
                  >
                    <span className="text-[12px] font-semibold">
                      {city.name}
                    </span>
                    <span className="text-[10px] text-[#8ea095]">
                      {city.country}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
