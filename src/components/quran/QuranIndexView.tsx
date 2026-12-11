import { useMemo, useState } from 'react';
import { BookOpen, Compass, Layers, Search, X } from 'lucide-react';
import type { QuranMetaPayload, QuranReaderMode } from '../../types';
import { CustomSelectSheet } from '../CustomSelectSheet';
import {
  normalizeArabicSearchInput,
  revelationLabel,
  toArabicDigits,
} from './QuranUtils';

type IndexSubTab = 'surahs' | 'juzs' | 'hizbs' | 'pages';
type RevelationFilter = 'all' | 'Meccan' | 'Medinan';

interface QuranIndexViewProps {
  meta: QuranMetaPayload;
  onOpenSegment: (
    mode: QuranReaderMode,
    value: number,
    highlightAyah?: { surahNumber: number; ayahNumber: number }
  ) => void;
  onLocateAndOpenPage: (params: {
    mode?: 'surah' | 'juz' | 'hizbQuarter' | 'ayah';
    value?: number;
    surah?: number;
    ayah?: number;
  }) => void;
}

export function QuranIndexView({
  meta,
  onOpenSegment,
  onLocateAndOpenPage,
}: QuranIndexViewProps) {
  const [subTab, setSubTab] = useState<IndexSubTab>('surahs');
  const [surahQuery, setSurahQuery] = useState('');
  const [revelationFilter, setRevelationFilter] =
    useState<RevelationFilter>('all');

  const [directPageInput, setDirectPageInput] = useState('');
  const [directSurahNum, setDirectSurahNum] = useState('1');
  const [directAyahNum, setDirectAyahNum] = useState('1');
  const [jumpError, setJumpError] = useState<string | null>(null);

  const surahMap = useMemo(() => {
    const map = new Map<number, (typeof meta.surahs)[number]>();
    for (const s of meta.surahs) map.set(s.number, s);
    return map;
  }, [meta.surahs]);

  const filteredSurahs = useMemo(() => {
    const rawQ = surahQuery.trim();
    const normQ = normalizeArabicSearchInput(rawQ);
    const numQ = Number(rawQ);

    return meta.surahs.filter((s) => {
      if (revelationFilter !== 'all' && s.revelationType !== revelationFilter) {
        return false;
      }
      if (!rawQ) return true;
      if (Number.isInteger(numQ) && numQ >= 1 && s.number === numQ) {
        return true;
      }
      const normName = normalizeArabicSearchInput(s.name);
      return (
        normName.includes(normQ) ||
        s.englishName.toLowerCase().includes(rawQ.toLowerCase())
      );
    });
  }, [meta.surahs, surahQuery, revelationFilter]);

  const hizbGroups = useMemo(() => {
    const groups: Array<{
      hizb: number;
      quarters: typeof meta.hizbQuarters;
    }> = [];
    for (let h = 1; h <= 60; h++) {
      groups.push({
        hizb: h,
        quarters: meta.hizbQuarters.filter((q) => q.hizb === h),
      });
    }
    return groups;
  }, [meta.hizbQuarters]);

  const quarterLabels = ['الأول', 'الثاني', 'الثالث', 'الرابع'];

  function handleDirectAyahJump(e: React.FormEvent) {
    e.preventDefault();
    setJumpError(null);
    const sNum = Number(directSurahNum);
    const aNum = Number(directAyahNum);
    const sMeta = surahMap.get(sNum);
    if (!sMeta) {
      setJumpError('يرجى اختيار سورة صحيحة.');
      return;
    }
    if (!Number.isInteger(aNum) || aNum < 1 || aNum > sMeta.numberOfAyahs) {
      setJumpError(
        `رقم الآية يجب أن يكون بين ١ و ${toArabicDigits(sMeta.numberOfAyahs)} في ${
          sMeta.name
        }.`
      );
      return;
    }
    onLocateAndOpenPage({ mode: 'ayah', surah: sNum, ayah: aNum });
  }

  function handleDirectPageJump(e: React.FormEvent) {
    e.preventDefault();
    setJumpError(null);
    const pNum = Number(directPageInput);
    if (!Number.isInteger(pNum) || pNum < 1 || pNum > 604) {
      setJumpError('رقم الصفحة يجب أن يكون بين ١ و ٦٠٤.');
      return;
    }
    onOpenSegment('page', pNum);
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation Tabs */}
      <div className="grid grid-cols-4 gap-1.5 bg-[#0f1512] border border-[#1f2c25] rounded-[16px] p-1">
        {[
          { id: 'surahs' as const, label: 'السور (١١٤)' },
          { id: 'juzs' as const, label: 'الأجزاء (٣٠)' },
          { id: 'hizbs' as const, label: 'الأحزاب (٦٠)' },
          { id: 'pages' as const, label: 'انتقال مباشر' },
        ].map((item) => {
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setJumpError(null);
                setSubTab(item.id);
              }}
              className={`min-h-[42px] rounded-[12px] text-[11px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#2a2315] border border-[#c9ad72]/70 text-[#f0d89d]'
                  : 'text-[#8ea095] hover:text-[#e4ece7]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. Surahs Index */}
      {subTab === 'surahs' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 bg-[#101613] border border-[#223029] rounded-[14px] px-3.5 h-12 focus-within:border-[#c9ad72]">
            <Search size={16} className="text-[#85948b] shrink-0" />
            <input
              value={surahQuery}
              onChange={(e) => setSurahQuery(e.target.value)}
              placeholder="ابحث باسم السورة أو رقمها (مثال: البقرة أو 2)..."
              className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f1f2ec] placeholder:text-[#66766d] focus:outline-none"
            />
            {surahQuery && (
              <button
                type="button"
                onClick={() => setSurahQuery('')}
                aria-label="مسح البحث"
                className="min-w-[36px] min-h-[36px] grid place-items-center text-[#93a098]"
              >
                <X size={15} />
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {[
                { id: 'all' as const, label: 'الكل' },
                { id: 'Meccan' as const, label: 'مكية' },
                { id: 'Medinan' as const, label: 'مدنية' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRevelationFilter(f.id)}
                  className={`min-h-[38px] px-3.5 rounded-[11px] text-[11px] font-semibold border transition-colors ${
                    revelationFilter === f.id
                      ? 'bg-[#1b3c2d] border-[#35694e] text-[#a5e1bd]'
                      : 'bg-[#101613] border-[#202c26] text-[#909f96]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-[#8d9c93] tabular-nums">
              {toArabicDigits(filteredSurahs.length)} سورة
            </span>
          </div>

          <div className="space-y-2">
            {filteredSurahs.map((s) => (
              <button
                key={s.number}
                type="button"
                onClick={() => onLocateAndOpenPage({ mode: 'surah', value: s.number })}
                className="w-full text-right rounded-[16px] border border-[#1f2b25] bg-gradient-to-l from-[#121915] to-[#0d1210] hover:border-[#c9ad72]/60 px-3.5 py-3 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[12px] bg-[#1a1811] border border-[#4a3e25] text-[#d6be86] text-[13px] font-bold grid place-items-center shrink-0 tabular-nums">
                    {toArabicDigits(s.number)}
                  </span>
                  <div className="min-w-0">
                    <b className="block font-amiri text-[19px] font-bold text-[#f4f2ea] leading-tight">
                      {s.name}
                    </b>
                    <span className="block text-[11px] text-[#8fa196] mt-0.5">
                      {revelationLabel(s.revelationType)} •{' '}
                      {toArabicDigits(s.numberOfAyahs)} آية
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-[#55c69a] shrink-0">
                  قراءة
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 2. Juzs Index (30) */}
      {subTab === 'juzs' && (
        <div className="grid grid-cols-1 gap-2">
          {meta.juzs.map((j) => {
            const startSurah = surahMap.get(j.surah);
            return (
              <button
                key={j.number}
                type="button"
                onClick={() => onLocateAndOpenPage({ mode: 'juz', value: j.number })}
                className="w-full text-right rounded-[16px] border border-[#1f2b25] bg-[#101613] hover:border-[#c9ad72]/60 px-3.5 py-3 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[12px] bg-[#182921] border border-[#2f5844] text-[#55c69a] text-[13px] font-bold grid place-items-center shrink-0">
                    {toArabicDigits(j.number)}
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[13px] font-bold text-[#f1f2ec]">
                      الجزء {toArabicDigits(j.number)} — {j.name}
                    </b>
                    <small className="block text-[11px] text-[#8ea095] mt-0.5">
                      يبدأ من {startSurah?.name || `سورة ${j.surah}`} • الآية{' '}
                      {toArabicDigits(j.ayah)}
                    </small>
                  </div>
                </div>
                <Compass size={16} className="text-[#c9ad72] shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* 3. Hizbs & Quarters Index (60 Hizbs / 240 Quarters) */}
      {subTab === 'hizbs' && (
        <div className="space-y-3">
          {hizbGroups.map((group) => {
            const firstQuarter = group.quarters[0];
            const firstSurah = firstQuarter
              ? surahMap.get(firstQuarter.surah)
              : null;
            return (
              <div
                key={group.hizb}
                className="rounded-[18px] border border-[#1f2b25] bg-[#101613] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <b className="text-[13px] font-bold text-[#f0d89d]">
                      الحزب {toArabicDigits(group.hizb)}
                    </b>
                    {firstSurah && firstQuarter && (
                      <span className="block text-[10px] text-[#8ea095] mt-0.5">
                        يبدأ من {firstSurah.name} — الآية{' '}
                        {toArabicDigits(firstQuarter.ayah)}
                      </span>
                    )}
                  </div>
                  <Layers size={15} className="text-[#55c69a]" />
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {group.quarters.map((q) => {
                    const qSurah = surahMap.get(q.surah);
                    return (
                      <button
                        key={q.number}
                        type="button"
                        onClick={() =>
                          onLocateAndOpenPage({ mode: 'hizbQuarter', value: q.number })
                        }
                        className="min-h-[44px] text-right rounded-[11px] border border-[#223029] bg-[#141c18] hover:border-[#c9ad72]/60 px-2.5 py-2 transition-colors"
                      >
                        <span className="block text-[11px] font-semibold text-[#e6ece8]">
                          الربع {quarterLabels[q.quarterIndex - 1] || q.quarterIndex}
                        </span>
                        <span className="block text-[10px] text-[#85988d] mt-0.5 truncate">
                          {qSurah?.name || `سورة ${q.surah}`} ({toArabicDigits(q.ayah)})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 4. Direct Jump (By Surah:Ayah or Page 1..604) */}
      {subTab === 'pages' && (
        <div className="space-y-4">
          {jumpError && (
            <div className="rounded-[14px] border border-[#563034] bg-[#211315] px-3.5 py-2.5 text-[12px] text-[#eba0a0]">
              {jumpError}
            </div>
          )}

          {/* Jump by Surah + Ayah */}
          <form
            onSubmit={handleDirectAyahJump}
            className="rounded-[18px] border border-[#23322a] bg-[#101613] p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-[#c9ad72]">
              <BookOpen size={16} />
              <h3 className="text-[13px] font-bold text-[#f1f2ec]">
                الانتقال إلى سورة وآية محددة
              </h3>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2">
                <span className="block text-[10px] text-[#8ea095] mb-1">
                  السورة
                </span>
                <CustomSelectSheet
                  ariaLabel="اختيار السورة"
                  value={directSurahNum}
                  options={meta.surahs.map((s) => ({
                    value: String(s.number),
                    label: `${toArabicDigits(s.number)}. ${s.name}`,
                    subtitle: `${toArabicDigits(s.numberOfAyahs)} آية`,
                  }))}
                  onChange={(val) => {
                    setDirectSurahNum(val);
                    setDirectAyahNum('1');
                  }}
                  title="اختيار السورة"
                  searchPlaceholder="ابحث باسم السورة..."
                  triggerClassName="w-full h-11 px-3 rounded-[11px] border border-[#24342b] bg-[#0b100e] text-[12px] text-[#f1f2ec]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-[#8ea095] mb-1">
                  رقم الآية
                </label>
                <input
                  type="number"
                  min={1}
                  max={surahMap.get(Number(directSurahNum))?.numberOfAyahs || 286}
                  value={directAyahNum}
                  onChange={(e) => setDirectAyahNum(e.target.value)}
                  className="w-full h-11 px-3 rounded-[11px] border border-[#24342b] bg-[#0b100e] text-[12px] text-[#f1f2ec] text-center focus:outline-none focus:border-[#55c69a]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold"
            >
              فتح الآية في المصحف
            </button>
          </form>

          {/* Jump by Page 1..604 */}
          <form
            onSubmit={handleDirectPageJump}
            className="rounded-[18px] border border-[#23322a] bg-[#101613] p-4 space-y-3"
          >
            <h3 className="text-[13px] font-bold text-[#f1f2ec]">
              الانتقال برقم الصفحة (١ إلى ٦٠٤)
            </h3>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={604}
                value={directPageInput}
                onChange={(e) => setDirectPageInput(e.target.value)}
                placeholder="أدخل رقم الصفحة (مثال: 1 أو 255)"
                className="flex-1 h-11 px-3 rounded-[11px] border border-[#24342b] bg-[#0b100e] text-[12px] text-[#f1f2ec] placeholder:text-[#65756c] focus:outline-none focus:border-[#c9ad72]"
              />
              <button
                type="submit"
                className="min-h-[44px] px-5 rounded-[11px] bg-[#2a2315] border border-[#c9ad72] text-[#f0d89d] text-[12px] font-bold"
              >
                انتقال
              </button>
            </div>

            <div className="pt-1">
              <span className="block text-[10px] text-[#8ea095] mb-2">
                صفحات شائعة:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'الفاتحة (١)', page: 1 },
                  { label: 'آية الكرسي (٤٢)', page: 42 },
                  { label: 'الكهف (٢٩٣)', page: 293 },
                  { label: 'يس (٤٤٠)', page: 440 },
                  { label: 'الملك (٥٦٢)', page: 562 },
                  { label: 'جزء عمّ (٥٨٢)', page: 582 },
                ].map((preset) => (
                  <button
                    key={preset.page}
                    type="button"
                    onClick={() => onOpenSegment('page', preset.page)}
                    className="min-h-[38px] px-3 rounded-[10px] border border-[#223029] bg-[#141c18] text-[11px] text-[#c7d4cc] hover:border-[#c9ad72]/60"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
