import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type { GamificationSummary, PrayerNameKey } from '../types';
import {
  PRAYER_LABELS,
  usePrayerTimes,
} from '../hooks/usePrayerTimes';
import { toArabicDigits } from './quran/QuranUtils';

const OBLIGATORY_PRAYER_LIST: readonly PrayerNameKey[] = [
  'Fajr',
  'Dhuhr',
  'Asr',
  'Maghrib',
  'Isha',
];

const OBLIGATORY_PRAYERS: ReadonlySet<PrayerNameKey> = new Set(
  OBLIGATORY_PRAYER_LIST
);

const PRAYER_DONE_STORAGE_PREFIX = 'zad_prayer_completed_v1';

function getCairoDateKey(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Cairo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value || '2026';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function getPrayerDoneStorageKey(userId: string, dateKey: string): string {
  return `${PRAYER_DONE_STORAGE_PREFIX}_${userId || 'guest'}_${dateKey}`;
}

function arrayToCompletedMap(
  list: unknown
): Partial<Record<PrayerNameKey, boolean>> {
  const result: Partial<Record<PrayerNameKey, boolean>> = {};
  if (!Array.isArray(list)) return result;
  for (const item of list) {
    if (typeof item === 'string' && OBLIGATORY_PRAYERS.has(item as PrayerNameKey)) {
      result[item as PrayerNameKey] = true;
    }
  }
  return result;
}

function loadCompletedPrayers(
  userId: string,
  dateKey: string
): Partial<Record<PrayerNameKey, boolean>> {
  try {
    const raw = window.localStorage.getItem(
      getPrayerDoneStorageKey(userId, dateKey)
    );
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const result: Partial<Record<PrayerNameKey, boolean>> = {};
    for (const key of OBLIGATORY_PRAYER_LIST) {
      if ((parsed as Record<string, unknown>)[key] === true) {
        result[key] = true;
      }
    }
    return result;
  } catch {
    return {};
  }
}

function saveCompletedPrayers(
  userId: string,
  dateKey: string,
  state: Partial<Record<PrayerNameKey, boolean>>
): void {
  try {
    window.localStorage.setItem(
      getPrayerDoneStorageKey(userId, dateKey),
      JSON.stringify(state)
    );
  } catch {
    // Ignore storage errors
  }
}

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
  userId?: string | null;
  getAuthHeaders?: () => Promise<Record<string, string>>;
  onGamificationUpdated?: (summary: GamificationSummary) => void;
  onNotifyToast: (msg: string) => void;
  refreshSignal?: number;
}

export function PrayerAndDateBanner({
  userId,
  getAuthHeaders,
  onGamificationUpdated,
  onNotifyToast,
}: PrayerAndDateBannerProps) {
  const prayer = usePrayerTimes();
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [citySearch, setCitySearch] = useState('');

  const effectiveUserId = userId || 'guest';
  const data = prayer.data;
  const next = prayer.nextPrayer;

  const [serverDateKey, setServerDateKey] = useState<string>(() =>
    getCairoDateKey()
  );
  const [completedPrayers, setCompletedPrayers] = useState<
    Partial<Record<PrayerNameKey, boolean>>
  >(() => loadCompletedPrayers(effectiveUserId, getCairoDateKey()));
  const [submittingKeys, setSubmittingKeys] = useState<Set<PrayerNameKey>>(
    () => new Set()
  );

  // Instant local cache hydration on user/day change
  useEffect(() => {
    setCompletedPrayers(loadCompletedPrayers(effectiveUserId, serverDateKey));
  }, [effectiveUserId, serverDateKey]);

  // Authoritative sync from server (reflects completions across devices/refreshes)
  useEffect(() => {
    if (!userId || !getAuthHeaders) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    let active = true;
    const syncToday = async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/gamification/prayers/today', {
          credentials: 'same-origin',
          headers,
        });
        if (!res.ok || !active) return;
        const json = (await res.json()) as {
          dateKey?: string;
          completedPrayers?: string[];
        };
        if (!active) return;
        const nextDateKey =
          typeof json.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(json.dateKey)
            ? json.dateKey
            : getCairoDateKey();
        const map = arrayToCompletedMap(json.completedPrayers);
        setServerDateKey(nextDateKey);
        setCompletedPrayers(map);
        saveCompletedPrayers(effectiveUserId, nextDateKey, map);
      } catch {
        // Keep cached state quietly if offline or transient network error
      }
    };

    void syncToday();
    return () => {
      active = false;
    };
  }, [userId, effectiveUserId, getAuthHeaders]);

  const handleCompletePrayer = async (key: PrayerNameKey) => {
    if (!OBLIGATORY_PRAYERS.has(key)) return;
    if (completedPrayers[key] || submittingKeys.has(key)) return;

    if (!userId || !getAuthHeaders) {
      onNotifyToast('يرجى تسجيل الدخول أولاً لتسجيل إتمام الصلاة وكسب النقاط.');
      return;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      onNotifyToast(
        'يلزم الاتصال بالإنترنت لتسجيل إتمام الصلاة واحتساب الـ10 نقاط بأمان.'
      );
      return;
    }

    setSubmittingKeys((prev) => {
      const nextSet = new Set(prev);
      nextSet.add(key);
      return nextSet;
    });

    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/gamification/prayer-complete', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ prayerKey: key }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        awarded?: boolean;
        alreadyCompleted?: boolean;
        dateKey?: string;
        completedPrayers?: string[];
        message?: string;
        error?: string;
        summary?: GamificationSummary;
      };

      if (!res.ok || payload.ok === false) {
        onNotifyToast(
          payload.error || 'تعذر تسجيل إتمام الصلاة حالياً، يرجى المحاولة لاحقاً.'
        );
        return;
      }

      const nextDateKey =
        typeof payload.dateKey === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(payload.dateKey)
          ? payload.dateKey
          : serverDateKey;
      const map = arrayToCompletedMap(payload.completedPrayers);
      map[key] = true;
      setServerDateKey(nextDateKey);
      setCompletedPrayers(map);
      saveCompletedPrayers(effectiveUserId, nextDateKey, map);

      if (payload.summary && onGamificationUpdated) {
        onGamificationUpdated(payload.summary);
      }

      if (payload.awarded) {
        onNotifyToast(payload.message || 'تقبّل الله، حصلت على 10 نقاط');
      } else if (payload.alreadyCompleted) {
        onNotifyToast(
          payload.message || `تم تسجيل إتمام صلاة ${PRAYER_LABELS[key]} لهذا اليوم بالفعل.`
        );
      }
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم حالياً، لم تُخصم أو تُضف أي نقاط.');
    } finally {
      setSubmittingKeys((prev) => {
        const nextSet = new Set(prev);
        nextSet.delete(key);
        return nextSet;
      });
    }
  };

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

  return (
    <section
      aria-label="التاريخ ومواقيت الصلاة"
      className="rounded-[20px] border border-[#2c3a31] bg-gradient-to-b from-[#111814] via-[#0d1310] to-[#0a0f0c] p-2.5 sm:p-3 space-y-2 shadow-[0_12px_30px_rgba(0,0,0,0.38)]"
    >
      {/* 1. Compact Hijri + Gregorian Date & Location Header */}
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/[0.07]">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5 text-[#c9ad72]">
            <CalendarDays size={13} className="shrink-0" />
            <span className="text-[11.5px] font-bold text-[#f4ead5] truncate">
              {data
                ? `${data.hijri.weekdayAr}، ${toArabicDigits(data.hijri.day)} ${
                    data.hijri.monthAr
                  } ${toArabicDigits(data.hijri.year)} هـ`
                : 'جاري تحميل التاريخ...'}
            </span>
          </div>
          {data && (
            <p className="text-[9.5px] text-[#8da095] pr-[19px] tabular-nums">
              {toArabicDigits(data.gregorian.formatted)}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCityModalOpen(true)}
            className="min-h-[30px] px-2 rounded-[9px] border border-[#25352c] bg-[#131b17] hover:border-[#c9ad72]/60 text-[9.5px] font-semibold text-[#d9e4dc] flex items-center gap-1 max-w-[132px]"
          >
            <MapPin size={11} className="text-[#c9ad72] shrink-0" />
            <span className="truncate">
              {data?.cityName || prayer.location.cityName}
            </span>
            <ChevronDown size={11} className="text-[#7e9186] shrink-0" />
          </button>

          <button
            type="button"
            disabled={prayer.locatingGps}
            onClick={() => void handleUseGps()}
            title="تحديد موقعي الحالي"
            aria-label="تحديد موقعي الحالي"
            className="min-w-[30px] min-h-[30px] rounded-[9px] border border-[#263f32] bg-[#13221b] text-[#55c69a] grid place-items-center"
          >
            {prayer.locatingGps ? (
              <LoaderCircle size={12} className="animate-spin" />
            ) : (
              <LocateFixed size={12} />
            )}
          </button>
        </div>
      </div>

      {/* 2. Next Prayer Highlight + Live Countdown */}
      {data && next && (
        <div className="rounded-[12px] border border-[#3a5547] bg-gradient-to-l from-[#142c21] to-[#101914] px-2.5 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-[8px] bg-[#1b3f2f] text-[#55c69a] grid place-items-center shrink-0">
              <Clock size={12.5} />
            </span>
            <div className="min-w-0">
              <span className="block text-[9.5px] text-[#9ec4b0] leading-tight">
                الصلاة القادمة {next.isTomorrow ? '(غداً)' : ''}
              </span>
              <b className="block text-[11.5px] font-bold text-[#f4ead5] leading-snug">
                {next.label} • {format12HourArabic(next.timeHHMM)}
              </b>
            </div>
          </div>

          <div className="text-left shrink-0">
            <span className="block text-[8.5px] text-[#c9ad72] font-semibold leading-tight">
              متبقي
            </span>
            <b
              dir="ltr"
              className="block text-[13px] font-bold text-[#83d2a7] tabular-nums tracking-wide leading-snug"
            >
              {toArabicDigits(next.formattedCountdown)}
            </b>
          </div>
        </div>
      )}

      {/* 3. Prayer Times Compact Grid (Fajr -> Isha) */}
      {prayer.loading && !data ? (
        <div className="py-4 flex items-center justify-center gap-2 text-[#55c69a]">
          <LoaderCircle size={16} className="animate-spin" />
          <span className="text-[10.5px] text-[#95a69c]">
            جاري جلب مواقيت الصلاة الدقيقة...
          </span>
        </div>
      ) : prayer.error && !data ? (
        <div className="rounded-[11px] border border-[#4e2d30] bg-[#1d1214] p-2.5 flex items-center justify-between gap-2">
          <span className="text-[10.5px] text-[#eba0a0]">{prayer.error}</span>
          <button
            type="button"
            onClick={() => void prayer.refresh()}
            className="min-h-[30px] px-2 rounded-[8px] border border-[#c9ad72]/60 text-[10.5px] font-semibold text-[#f0d89d] flex items-center gap-1 shrink-0"
          >
            <RefreshCw size={11} />
            <span>تحديث</span>
          </button>
        </div>
      ) : (
        data && (
          <div className="space-y-1.5">
            {OBLIGATORY_PRAYER_LIST.map((key) => {
              const isNext = next?.key === key && !next.isTomorrow;
              const isCompleted = Boolean(completedPrayers[key]);
              const isSubmitting = submittingKeys.has(key);
              return (
                <button
                  key={key}
                  type="button"
                  disabled={isCompleted || isSubmitting}
                  onClick={() => void handleCompletePrayer(key)}
                  aria-pressed={isCompleted}
                  aria-label={
                    isCompleted
                      ? `تم إتمام صلاة ${PRAYER_LABELS[key]} اليوم`
                      : `هل أتممت صلاة ${PRAYER_LABELS[key]}؟ اضغط هنا لتسجيل الإتمام وكسب 10 نقاط`
                  }
                  className={`w-full min-h-[44px] rounded-[12px] border px-2.5 py-2 flex items-center justify-between gap-2 text-right transition-all ${
                    isCompleted
                      ? 'border-[#2e7a57] bg-gradient-to-l from-[#123022] to-[#0d1712] cursor-default'
                      : isNext
                        ? 'border-[#c9ad72] bg-gradient-to-l from-[#262013] to-[#15130c] shadow-[0_0_0_1px_rgba(201,173,114,0.25)] hover:border-[#dfc282] active:scale-[0.99]'
                        : 'border-[#1f2e26] bg-[#0e1411] hover:border-[#3fa577]/70 active:scale-[0.99]'
                  }`}
                >
                  <div className="flex items-center gap-2 shrink-0 min-w-[106px]">
                    <span
                      className={`text-[11.5px] font-bold leading-none ${
                        isCompleted
                          ? 'text-[#7be3b3]'
                          : isNext
                            ? 'text-[#f0d89d]'
                            : 'text-[#e3ebe6]'
                      }`}
                    >
                      {PRAYER_LABELS[key]}
                    </span>
                    <b
                      className={`text-[10.5px] font-semibold tabular-nums leading-none ${
                        isCompleted
                          ? 'text-[#a3e8c8]'
                          : isNext
                            ? 'text-[#55c69a]'
                            : 'text-[#9bb0a4]'
                      }`}
                    >
                      {format12HourArabic(data.timings[key])}
                    </b>
                  </div>

                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-[10px] sm:text-[10.5px] leading-tight truncate ${
                        isCompleted
                          ? 'font-bold text-[#67dda6]'
                          : 'font-medium text-[#b9cdc2]'
                      }`}
                    >
                      {isCompleted
                        ? 'تمت الصلاة (+١٠ نقاط)'
                        : 'هل أتممت الصلاة؟ اضغط هنا'}
                    </span>

                    <span
                      className={`w-[26px] h-[26px] rounded-full border-2 grid place-items-center shrink-0 transition-all ${
                        isCompleted
                          ? 'border-[#46d194] bg-[#1a5c3f] text-[#effff7] shadow-[0_0_12px_rgba(70,209,148,0.45)]'
                          : 'border-[#3fa577]/80 bg-[#10241b] text-[#55d49c]'
                      }`}
                    >
                      {isSubmitting ? (
                        <LoaderCircle size={13} className="animate-spin" />
                      ) : (
                        <Check size={14} strokeWidth={3} />
                      )}
                    </span>
                  </div>
                </button>
              );
            })}

            <div className="flex items-center justify-center gap-1.5 pt-0.5 text-[9.5px] text-[#83968b]">
              <span>{PRAYER_LABELS.Sunrise}:</span>
              <b className="font-semibold text-[#b8c7be] tabular-nums">
                {format12HourArabic(data.timings.Sunrise)}
              </b>
            </div>
          </div>
        )
      )}

      {/* Calculation Method Attribution */}
      {data && (
        <p className="text-[8.5px] text-[#708278] text-center leading-tight">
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
