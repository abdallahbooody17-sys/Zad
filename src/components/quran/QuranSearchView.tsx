import { useState } from 'react';
import { BookOpen, LoaderCircle, Search, X } from 'lucide-react';
import type { QuranSearchMatch } from '../../types';
import {
  getQuranCachedPageCount,
  searchOfflineQuran,
} from '../../utils/offlineDb';
import { revelationLabel, toArabicDigits } from './QuranUtils';

interface QuranSearchViewProps {
  onOpenMatch: (match: QuranSearchMatch) => void;
}

const SUGGESTED_WORDS = ['الله', 'الرحمة', 'الصبر', 'القلب', 'التقوى', 'الذكر'];

export function QuranSearchView({ onOpenMatch }: QuranSearchViewProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [matches, setMatches] = useState<QuranSearchMatch[]>([]);

  async function runOfflineSearchFallback(cleaned: string): Promise<boolean> {
    const cachedPages = await getQuranCachedPageCount();
    if (cachedPages === 0) return false;
    const offlineRes = await searchOfflineQuran(cleaned);
    setTotalCount(offlineRes.count);
    setMatches(offlineRes.matches);
    return true;
  }

  async function runSearch(rawWord: string) {
    const cleaned = rawWord.trim();
    if (cleaned.length < 2) {
      setError('يرجى إدخال كلمتين أو حرفين على الأقل للبحث.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const handledOffline = await runOfflineSearchFallback(cleaned);
        if (handledOffline) return;
      }

      const res = await fetch(
        `/api/quran/search?q=${encodeURIComponent(cleaned)}`
      );
      if (!res.ok) {
        const handledOffline = await runOfflineSearchFallback(cleaned);
        if (handledOffline) return;
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'تعذر تنفيذ البحث حالياً.');
      }
      const data = (await res.json()) as {
        count: number;
        matches: QuranSearchMatch[];
      };
      setTotalCount(data.count);
      setMatches(data.matches || []);
    } catch (err: unknown) {
      const handledOffline = await runOfflineSearchFallback(cleaned);
      if (!handledOffline) {
        setError(
          err instanceof Error ? err.message : 'حدث خطأ أثناء البحث في القرآن.'
        );
      }
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void runSearch(query);
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="flex-1 flex items-center gap-2 bg-[#101613] border border-[#223029] rounded-[14px] px-3.5 h-12 focus-within:border-[#c9ad72]">
          <Search size={16} className="text-[#85948b] shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن كلمة أو عبارة في القرآن الكريم..."
            className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f1f2ec] placeholder:text-[#66766d] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setMatches([]);
                setTotalCount(null);
                setError(null);
              }}
              aria-label="مسح البحث"
              className="min-w-[36px] min-h-[36px] grid place-items-center text-[#93a098]"
            >
              <X size={15} />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={loading}
          className="min-h-[48px] px-4 rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold shrink-0"
        >
          {loading ? <LoaderCircle size={16} className="animate-spin" /> : 'بحث'}
        </button>
      </form>

      {/* Suggested Keywords */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[10px] text-[#839289] ml-1">مقترحات:</span>
        {SUGGESTED_WORDS.map((word) => (
          <button
            key={word}
            type="button"
            onClick={() => {
              setQuery(word);
              void runSearch(word);
            }}
            className="min-h-[34px] px-3 rounded-[10px] border border-[#202c26] bg-[#101613] text-[11px] text-[#b4c4ba] hover:border-[#c9ad72]/60"
          >
            {word}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-[14px] border border-[#563034] bg-[#211315] p-3.5 text-[12px] text-[#eba0a0]">
          {error}
        </div>
      )}

      {totalCount !== null && !loading && !error && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px] text-[#95a69c]">
            <span>
              النتائج: {toArabicDigits(totalCount)} موضع{' '}
              {totalCount > matches.length
                ? `(عرض أول ${toArabicDigits(matches.length)})`
                : ''}
            </span>
            <span className="text-[#c9ad72]">اضغط على الآية لفتحها</span>
          </div>

          {matches.length === 0 ? (
            <div className="rounded-[16px] border border-[#202c26] bg-[#101613] py-10 text-center text-[12px] text-[#8d9c93]">
              لم يُعثر على نتائج مطابقة في نص القرآن الكريم.
            </div>
          ) : (
            <div className="space-y-2.5">
              {matches.map((m) => (
                <button
                  key={m.number}
                  type="button"
                  onClick={() => onOpenMatch(m)}
                  className="w-full text-right rounded-[16px] border border-[#202c26] bg-[#101613] hover:border-[#c9ad72]/60 p-4 space-y-2 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#c9ad72]">
                      {m.surahName} • الآية {toArabicDigits(m.numberInSurah)}
                    </span>
                    <span className="text-[10px] text-[#84958b] flex items-center gap-1">
                      <BookOpen size={12} />
                      <span>{revelationLabel(m.revelationType)}</span>
                    </span>
                  </div>
                  <p className="font-amiri text-[19px] leading-[1.9] text-[#f1f2ec]">
                    {m.text}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
