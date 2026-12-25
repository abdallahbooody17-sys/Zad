import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Globe2, Phone, Search, X } from 'lucide-react';
import {
  WORLD_COUNTRIES,
  getCountryByCode,
  toAsciiDigits,
  type WorldCountry,
} from '../utils/worldCountries';

interface CountryPhoneFieldsProps {
  countryCode: string;
  onCountryChange: (country: WorldCountry) => void;
  phone: string;
  onPhoneChange: (val: string) => void;
  timezone: string;
  onTimezoneChange: (tz: string) => void;
  showTimezonePicker?: boolean;
  disabled?: boolean;
}

export const CountryPhoneFields: React.FC<CountryPhoneFieldsProps> = ({
  countryCode,
  onCountryChange,
  phone,
  onPhoneChange,
  timezone,
  onTimezoneChange,
  showTimezonePicker = true,
  disabled = false,
}) => {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState('');

  const selectedCountry = useMemo(
    () => getCountryByCode(countryCode) || WORLD_COUNTRIES[0],
    [countryCode]
  );

  const filteredCountries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return WORLD_COUNTRIES;
    return WORLD_COUNTRIES.filter(
      (c) =>
        c.nameAr.includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.dialCode.includes(q.replace(/^\+/, '')) ||
        c.code.toLowerCase().includes(q)
    );
  }, [search]);

  const timezoneOptions = useMemo(() => {
    const base = [...selectedCountry.timezones];
    if (timezone && !base.some((t) => t.value === timezone)) {
      base.unshift({ value: timezone, labelAr: `${timezone} (توقيت الجهاز)` });
    }
    return base;
  }, [selectedCountry.timezones, timezone]);

  const maxInputLen =
    selectedCountry.code === 'EG' ? 14 : Math.max(selectedCountry.maxLen + 4, 15);

  return (
    <div className="space-y-3">
      <div className="block text-[11px] text-[#c9d1cb]">
        <span className="block mb-1.5">الدولة</span>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setSearch('');
            setSheetOpen(true);
          }}
          className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] hover:border-[#3e6150] rounded-[12px] px-3.5 text-[13px] text-[#f1f2ec] flex items-center justify-between gap-2 transition-colors disabled:opacity-60"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="text-[18px] leading-none shrink-0">
              {selectedCountry.flag}
            </span>
            <span className="font-semibold truncate">{selectedCountry.nameAr}</span>
          </span>
          <span className="flex items-center gap-1.5 shrink-0 text-[#9de6c0]" dir="ltr">
            <span className="text-[12px] font-bold tabular-nums">
              +{selectedCountry.dialCode}
            </span>
            <ChevronDown size={15} className="text-[#7c9487]" />
          </span>
        </button>
      </div>

      <label className="block text-[11px] text-[#c9d1cb]">
        <span className="block mb-1.5">رقم الهاتف</span>
        <div className="relative flex items-center">
          <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#55c69a] pointer-events-none">
            <Phone size={15} />
          </span>
          <input
            type="tel"
            dir="ltr"
            inputMode="tel"
            maxLength={maxInputLen}
            autoComplete="tel"
            disabled={disabled}
            value={phone}
            onChange={(e) => {
              const ascii = toAsciiDigits(e.target.value);
              const cleaned = ascii.replace(/[^0-9+\s-]/g, '').slice(0, maxInputLen);
              onPhoneChange(cleaned);
            }}
            placeholder={selectedCountry.example}
            className="w-full min-h-[46px] bg-[#080d0b] border border-[#26342c] rounded-[12px] pl-14 pr-10 text-[13px] tracking-wider text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a] disabled:opacity-60"
          />
          <span
            dir="ltr"
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] text-[#75857c] tabular-nums pointer-events-none"
          >
            +{selectedCountry.dialCode}
          </span>
        </div>
      </label>

      {showTimezonePicker && (
        <label className="block text-[11px] text-[#c9d1cb]">
          <span className="flex items-center gap-1.5 mb-1.5">
            <Globe2 size={12} className="text-[#c9ad72]" />
            <span>المنطقة الزمنية (IANA)</span>
          </span>
          <select
            value={timezone}
            disabled={disabled}
            onChange={(e) => onTimezoneChange(e.target.value)}
            className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a] disabled:opacity-60"
          >
            {timezoneOptions.map((item) => (
              <option key={item.value} value={item.value}>
                {item.labelAr}
              </option>
            ))}
          </select>
        </label>
      )}

      {sheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setSheetOpen(false)}
          >
            <div
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[460px] max-h-[82dvh] rounded-t-[24px] sm:rounded-[24px] bg-[#0f1613] border border-[#26382f] shadow-[0_-18px_60px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden"
            >
              <div className="p-4 border-b border-[#1d2b24] flex items-center justify-between gap-2">
                <b className="text-[14px] font-bold text-[#f1f2ec]">
                  اختر الدولة ومفتاح الاتصال
                </b>
                <button
                  type="button"
                  aria-label="إغلاق"
                  onClick={() => setSheetOpen(false)}
                  className="w-9 h-9 rounded-[10px] border border-[#25362d] bg-[#14201b] text-[#9eb0a5] grid place-items-center"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-3 border-b border-[#1a2620]">
                <div className="relative">
                  <Search
                    size={15}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6d8075]"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ابحث باسم الدولة أو المفتاح الدولي (+966)..."
                    className="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] pr-9 pl-3 text-[12px] text-[#f1f2ec] placeholder:text-[#5c6b62] focus:outline-none focus:border-[#55c69a]"
                  />
                </div>
              </div>

              <div className="overflow-y-auto p-2 space-y-1">
                {filteredCountries.length === 0 ? (
                  <p className="py-8 text-center text-[12px] text-[#8ea095]">
                    لا توجد دولة مطابقة للبحث.
                  </p>
                ) : (
                  filteredCountries.map((c) => {
                    const active = c.code === selectedCountry.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => {
                          onCountryChange(c);
                          if (!c.timezones.some((t) => t.value === timezone)) {
                            onTimezoneChange(c.timezones[0]?.value || 'Africa/Cairo');
                          }
                          setSheetOpen(false);
                        }}
                        className={`w-full min-h-[46px] px-3 rounded-[12px] flex items-center justify-between gap-2 text-right transition-colors ${
                          active
                            ? 'bg-[#173226] border border-[#2d5944] text-[#9de6c0]'
                            : 'hover:bg-[#141f1a] border border-transparent text-[#e2e7e3]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className="text-[19px] leading-none shrink-0">
                            {c.flag}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[13px] font-semibold truncate">
                              {c.nameAr}
                            </span>
                            <span className="block text-[10px] text-[#7f9387] truncate">
                              {c.nameEn}
                            </span>
                          </span>
                        </span>
                        <span
                          dir="ltr"
                          className="text-[12px] font-bold tabular-nums text-[#c9ad72] shrink-0"
                        >
                          +{c.dialCode}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
