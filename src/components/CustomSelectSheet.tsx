import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SelectSheetOption {
  value: string;
  label: string;
  subtitle?: string;
}

interface CustomSelectSheetProps {
  value: string;
  options: SelectSheetOption[];
  onChange: (nextValue: string) => void;
  title: string;
  subtitle?: string;
  placeholder?: string;
  ariaLabel?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  triggerClassName?: string;
  triggerLabel?: string;
  icon?: React.ReactNode;
}

export const CustomSelectSheet: React.FC<CustomSelectSheetProps> = ({
  value,
  options,
  onChange,
  title,
  subtitle,
  placeholder = 'اختر...',
  ariaLabel,
  searchable,
  searchPlaceholder = 'ابحث هنا...',
  triggerClassName = '',
  triggerLabel,
  icon,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const activeOptionRef = useRef<HTMLButtonElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const showSearch = searchable ?? options.length > 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.subtitle ? opt.subtitle.toLowerCase().includes(q) : false)
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      activeOptionRef.current?.scrollIntoView({
        block: 'center',
        behavior: 'smooth',
      });
    }, 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const displayLabel = triggerLabel || selectedOption?.label || placeholder;

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel || title}
        onClick={() => setOpen(true)}
        className={`flex items-center justify-between gap-2 text-right transition-colors ${
          triggerClassName ||
          'w-full min-h-[42px] px-3 rounded-[12px] border border-[#24342b] bg-[#0c1310] hover:border-[#c9ad72]/60 text-[12px] font-semibold text-[#eef3ee]'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {icon && <span className="shrink-0 text-[#c9ad72]">{icon}</span>}
          <span className="truncate">{displayLabel}</span>
        </span>
        <ChevronDown size={15} className="shrink-0 text-[#8ea095]" />
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setOpen(false)}
          >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            dir="rtl"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] max-h-[82dvh] flex flex-col rounded-t-[26px] sm:rounded-[22px] bg-gradient-to-b from-[#131c18] to-[#0a0f0d] border-t border-x sm:border border-[#2a3b31] p-4 pb-6 space-y-3 shadow-[0_24px_64px_rgba(0,0,0,0.88)]"
          >
            <div className="w-10 h-1 rounded-full bg-[#324239] mx-auto shrink-0 sm:hidden" />

            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <h3 className="text-[14px] font-bold text-[#f4ead5] truncate">
                  {title}
                </h3>
                {subtitle && (
                  <p className="text-[11px] text-[#8ea095] mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="إغلاق"
                className="min-w-[40px] min-h-[40px] rounded-[11px] border border-[#23322a] bg-[#0f1613] text-[#9eb0a5] grid place-items-center shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {showSearch && (
              <div className="flex items-center gap-2 bg-[#090e0c] border border-[#223029] focus-within:border-[#c9ad72] rounded-[12px] px-3 h-11 shrink-0">
                <Search size={15} className="text-[#85948b] shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f1f2ec] placeholder:text-[#66766d] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="مسح البحث"
                    className="min-w-[28px] min-h-[28px] grid place-items-center text-[#8ea095]"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-1.5 pl-0.5">
              {filteredOptions.map((opt) => {
                const isSelected = opt.value === value;
                return (
                  <button
                    key={opt.value}
                    ref={isSelected ? activeOptionRef : null}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-[13px] border text-right flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-gradient-to-l from-[#1c3629] to-[#17221b] border-[#55c69a] text-[#f4ead5]'
                        : 'bg-[#0e1512] border-[#1f2c25] text-[#dce4de] hover:border-[#c9ad72]/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="block text-[12px] font-semibold leading-relaxed">
                        {opt.label}
                      </span>
                      {opt.subtitle && (
                        <span className="block text-[10px] text-[#8ea095] mt-0.5">
                          {opt.subtitle}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <span className="w-6 h-6 rounded-full bg-[#243e30] border border-[#55c69a]/70 text-[#c9ad72] grid place-items-center shrink-0">
                        <Check size={13} />
                      </span>
                    )}
                  </button>
                );
              })}

              {filteredOptions.length === 0 && (
                <div className="py-8 text-center text-[12px] text-[#8ea095]">
                  لا توجد نتائج مطابقة للبحث.
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};
