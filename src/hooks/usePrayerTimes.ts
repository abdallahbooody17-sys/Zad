import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EgyptCityItem,
  PrayerNameKey,
  PrayerTimesPayload,
  SavedPrayerLocation,
} from '../types';
import {
  idbGetKV,
  idbSetKV,
  loadOfflinePrayerTimes,
  saveOfflinePrayerTimes,
} from '../utils/offlineDb';

const LOCATION_STORAGE_KEY = 'zad_prayer_location_v1';
const CACHE_STORAGE_KEY = 'zad_prayer_cache_v1';

const DEFAULT_LOCATION: SavedPrayerLocation = {
  mode: 'city',
  cityKey: 'cairo',
  cityName: 'القاهرة، مصر',
  lat: 30.0444,
  lon: 31.2357,
};

export const PRAYER_LABELS: Record<PrayerNameKey, string> = {
  Fajr: 'الفجر',
  Sunrise: 'الشروق',
  Dhuhr: 'الظهر',
  Asr: 'العصر',
  Maghrib: 'المغرب',
  Isha: 'العشاء',
};

export const PRAYER_ORDER: PrayerNameKey[] = [
  'Fajr',
  'Sunrise',
  'Dhuhr',
  'Asr',
  'Maghrib',
  'Isha',
];

function getTodayIsoInTimezone(timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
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

function getSecondsSinceMidnightInTimezone(timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === 'minute')?.value || 0);
    const s = Number(parts.find((p) => p.type === 'second')?.value || 0);
    return h * 3600 + m * 60 + s;
  } catch {
    const now = new Date();
    return now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
  }
}

function parseHHMMToSeconds(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr || 0);
  const m = Number(mStr || 0);
  return h * 3600 + m * 60;
}

export interface NextPrayerCountdown {
  key: PrayerNameKey;
  label: string;
  timeHHMM: string;
  isTomorrow: boolean;
  remainingSeconds: number;
  formattedCountdown: string;
}

export function computeNextPrayer(
  payload: PrayerTimesPayload | null
): NextPrayerCountdown | null {
  if (!payload) return null;

  const nowSecs = getSecondsSinceMidnightInTimezone(
    payload.timezone || 'Africa/Cairo'
  );

  for (const key of PRAYER_ORDER) {
    const tStr = payload.timings[key];
    const targetSecs = parseHHMMToSeconds(tStr);
    if (targetSecs > nowSecs) {
      const diff = targetSecs - nowSecs;
      return {
        key,
        label: PRAYER_LABELS[key],
        timeHHMM: tStr,
        isTomorrow: false,
        remainingSeconds: diff,
        formattedCountdown: formatDurationHHMMSS(diff),
      };
    }
  }

  // All today's prayers passed -> next is tomorrow's Fajr
  const tomorrowFajrSecs = parseHHMMToSeconds(
    payload.tomorrowFajr || payload.timings.Fajr
  );
  const diff = Math.max(0, 86400 - nowSecs + tomorrowFajrSecs);
  return {
    key: 'Fajr',
    label: 'الفجر',
    timeHHMM: payload.tomorrowFajr || payload.timings.Fajr,
    isTomorrow: true,
    remainingSeconds: diff,
    formattedCountdown: formatDurationHHMMSS(diff),
  };
}

function formatDurationHHMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(
    2,
    '0'
  )}:${String(secs).padStart(2, '0')}`;
}

export function usePrayerTimes() {
  const [location, setLocation] = useState<SavedPrayerLocation>(() => {
    try {
      const raw = localStorage.getItem(LOCATION_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SavedPrayerLocation>;
        if (
          typeof parsed.lat === 'number' &&
          typeof parsed.lon === 'number' &&
          typeof parsed.cityName === 'string'
        ) {
          return {
            mode: parsed.mode === 'gps' ? 'gps' : 'city',
            cityKey: parsed.cityKey,
            cityName: parsed.cityName,
            lat: parsed.lat,
            lon: parsed.lon,
          };
        }
      }
    } catch {
      // Ignore storage error
    }
    return DEFAULT_LOCATION;
  });

  const [data, setData] = useState<PrayerTimesPayload | null>(() => {
    try {
      const raw = localStorage.getItem(CACHE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PrayerTimesPayload;
        const todayIso = getTodayIsoInTimezone(
          parsed.timezone || 'Africa/Cairo'
        );
        if (parsed.isoDate === todayIso && parsed.timings) {
          return parsed;
        }
      }
    } catch {
      // Ignore cache error
    }
    return null;
  });

  const [cities, setCities] = useState<EgyptCityItem[]>([]);
  const [loading, setLoading] = useState(!data);
  const [locatingGps, setLocatingGps] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nextPrayer, setNextPrayer] = useState<NextPrayerCountdown | null>(() =>
    computeNextPrayer(data)
  );
  const dataRef = useRef<PrayerTimesPayload | null>(data);
  dataRef.current = data;

  const loadCities = useCallback(async () => {
    const cachedCities = await idbGetKV<EgyptCityItem[]>('prayer_cities');
    if (cachedCities && cachedCities.length > 0) {
      setCities(cachedCities);
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const res = await fetch('/api/prayer-times/cities');
      if (res.ok) {
        const json = (await res.json()) as { cities?: EgyptCityItem[] };
        if (Array.isArray(json.cities)) {
          setCities(json.cities);
          void idbSetKV('prayer_cities', json.cities);
        }
      }
    } catch {
      // Keep cached cities until retried
    }
  }, []);

  const fetchTimings = useCallback(async (loc: SavedPrayerLocation) => {
    const locKey =
      loc.mode === 'city' && loc.cityKey
        ? `city:${loc.cityKey}`
        : `gps:${loc.lat.toFixed(2)}:${loc.lon.toFixed(2)}`;

    if (!dataRef.current) {
      const idbCached =
        (await loadOfflinePrayerTimes(locKey)) ||
        (await loadOfflinePrayerTimes('latest'));
      if (idbCached?.timings) {
        setData(idbCached);
        setNextPrayer(computeNextPrayer(idbCached));
      }
    }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (loc.mode === 'city' && loc.cityKey) {
          params.set('cityKey', loc.cityKey);
        } else {
          params.set('lat', String(loc.lat));
          params.set('lon', String(loc.lon));
          if (loc.cityName && loc.mode === 'city') {
            params.set('cityName', loc.cityName);
          }
          try {
            const deviceTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
            if (deviceTz) params.set('timezone', deviceTz);
          } catch {
            // Leave server coordinate-based timezone fallback
          }
        }

        const res = await fetch(`/api/prayer-times?${params.toString()}`);
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'تعذر جلب مواقيت الصلاة.');
        }

        const payload = (await res.json()) as PrayerTimesPayload;
        setData(payload);
        setNextPrayer(computeNextPrayer(payload));
        void saveOfflinePrayerTimes(locKey, payload);
        void saveOfflinePrayerTimes('latest', payload);
        try {
          localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(payload));
          // Update GPS resolved cityName if returned from backend
          if (loc.mode === 'gps' && payload.cityName) {
            const updatedLoc: SavedPrayerLocation = {
              ...loc,
              cityName: payload.cityName,
            };
            localStorage.setItem(
              LOCATION_STORAGE_KEY,
              JSON.stringify(updatedLoc)
            );
          }
        } catch {
          // Ignore storage error
        }
    } catch (err: unknown) {
      if (!dataRef.current) {
        const idbCached =
          (await loadOfflinePrayerTimes(locKey)) ||
          (await loadOfflinePrayerTimes('latest'));
        if (idbCached?.timings) {
          setData(idbCached);
          setNextPrayer(computeNextPrayer(idbCached));
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'تعذر الاتصال لجلب مواقيت الصلاة الحقيقية.'
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCities();
  }, [loadCities]);

  useEffect(() => {
    void fetchTimings(location);
  }, [location, fetchTimings]);

  // 1-second live countdown + automatic daily rollover check at midnight
  useEffect(() => {
    if (!data) return;
    setNextPrayer(computeNextPrayer(data));

    const timer = window.setInterval(() => {
      setNextPrayer(computeNextPrayer(data));
      const currentIso = getTodayIsoInTimezone(
        data.timezone || 'Africa/Cairo'
      );
      if (currentIso !== data.isoDate) {
        void fetchTimings(location);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [data, location, fetchTimings]);

  // Refresh when app returns to foreground (e.g. next day or after admin changes hijri offset)
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchTimings(location);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [location, fetchTimings]);

  const selectCity = useCallback((city: EgyptCityItem) => {
    const nextLoc: SavedPrayerLocation = {
      mode: 'city',
      cityKey: city.key,
      cityName: `${city.name}، ${city.country}`,
      lat: city.lat,
      lon: city.lon,
    };
    setLocation(nextLoc);
    try {
      localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(nextLoc));
    } catch {
      // Ignore storage error
    }
  }, []);

  const detectCurrentLocation = useCallback((): Promise<{
    ok: boolean;
    message: string;
  }> => {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) {
        resolve({
          ok: false,
          message: 'المتصفح الحالي لا يدعم تحديد الموقع الجغرافي تلقائياً.',
        });
        return;
      }
      setLocatingGps(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const nextLoc: SavedPrayerLocation = {
            mode: 'gps',
            cityName: 'جاري تحديد المدينة...',
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
          };
          setLocation(nextLoc);
          try {
            localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(nextLoc));
          } catch {
            // Ignore storage error
          }
          setLocatingGps(false);
          resolve({
            ok: true,
            message: 'تم تحديد موقعك وتحديث مواقيت الصلاة بدقة.',
          });
        },
        (err) => {
          setLocatingGps(false);
          const msg =
            err.code === err.PERMISSION_DENIED
              ? 'تم رفض إذن الموقع الجغرافي. يمكنك اختيار مدينتك يدوياً.'
              : 'تعذر الحصول على الإحداثيات الحالية. يمكنك اختيار المدينة يدوياً.';
          resolve({ ok: false, message: msg });
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
      );
    });
  }, []);

  return {
    data,
    cities,
    loading,
    locatingGps,
    error,
    location,
    nextPrayer,
    refresh: () => fetchTimings(location),
    selectCity,
    detectCurrentLocation,
  };
}
