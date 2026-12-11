import { useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpenText,
  Check,
  Copy,
  Heart,
  LoaderCircle,
  MapPin,
  Pause,
  Play,
  Share2,
  X,
} from 'lucide-react';
import {
  TAFSIR_EDITIONS,
  type QuranAyah,
  type TafsirEditionId,
} from '../../types';
import { toArabicDigits } from './QuranUtils';

interface TafsirApiResponse {
  available: boolean;
  edition: TafsirEditionId;
  bookName: string;
  author: string;
  sourceName: string;
  text: string | null;
  translationText: string | null;
  translationSource: string | null;
  message: string | null;
}

interface AyahDetailModalProps {
  ayah: QuranAyah | null;
  preferredTafsir: TafsirEditionId;
  showTranslation: boolean;
  isFavorite: boolean;
  existingTitle?: string | null;
  existingNote?: string | null;
  isBookmarked: boolean;
  isPlayingThisAyah: boolean;
  audioLoading: boolean;
  onClose: () => void;
  onChangeTafsirEdition: (edition: TafsirEditionId) => void;
  onTogglePlayAyah: (ayah: QuranAyah) => void;
  onToggleFavorite: (ayah: QuranAyah) => Promise<void>;
  onSaveBookmark: (
    ayah: QuranAyah,
    options: { title?: string; note?: string }
  ) => Promise<void>;
  onRemoveBookmark: (ayah: QuranAyah) => Promise<void>;
  onMarkLastRead: (ayah: QuranAyah) => Promise<void>;
  onNotifyToast: (msg: string) => void;
}

export function AyahDetailModal({
  ayah,
  preferredTafsir,
  showTranslation,
  isFavorite,
  existingTitle,
  existingNote,
  isBookmarked,
  isPlayingThisAyah,
  audioLoading,
  onClose,
  onChangeTafsirEdition,
  onTogglePlayAyah,
  onToggleFavorite,
  onSaveBookmark,
  onRemoveBookmark,
  onMarkLastRead,
  onNotifyToast,
}: AyahDetailModalProps) {
  const [edition, setEdition] = useState<TafsirEditionId>(preferredTafsir);
  const [tafsirData, setTafsirData] = useState<TafsirApiResponse | null>(null);
  const [tafsirLoading, setTafsirLoading] = useState(false);
  const [tafsirError, setTafsirError] = useState<string | null>(null);

  const [bookmarkNoteOpen, setBookmarkNoteOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setEdition(preferredTafsir);
  }, [preferredTafsir]);

  useEffect(() => {
    if (!ayah) return;
    setTitleInput(
      existingTitle ||
        `صفحة ${toArabicDigits(ayah.page)} — ${ayah.surahName} (آية ${toArabicDigits(
          ayah.numberInSurah
        )})`
    );
    setNoteInput(existingNote || '');
    setBookmarkNoteOpen(false);
  }, [ayah, existingTitle, existingNote]);

  useEffect(() => {
    if (!ayah) return;
    let active = true;
    setTafsirLoading(true);
    setTafsirError(null);

    fetch(
      `/api/quran/tafsir?surah=${ayah.surahNumber}&ayah=${
        ayah.numberInSurah
      }&edition=${encodeURIComponent(edition)}&withTranslation=${
        showTranslation ? '1' : '0'
      }`
    )
      .then(async (res) => {
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'تعذر تحميل التفسير.');
        }
        return (await res.json()) as TafsirApiResponse;
      })
      .then((data) => {
        if (active) {
          setTafsirData(data);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setTafsirError(
            err instanceof Error
              ? err.message
              : 'تعذر الاتصال بمصدر التفسير المعتمد.'
          );
          setTafsirData(null);
        }
      })
      .finally(() => {
        if (active) setTafsirLoading(false);
      });

    return () => {
      active = false;
    };
  }, [ayah, edition, showTranslation]);

  if (!ayah) return null;

  const formattedShareText = `﴿ ${ayah.text} ﴾\n[${ayah.surahName} — الآية ${toArabicDigits(
    ayah.numberInSurah
  )}]`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(formattedShareText);
      setCopied(true);
      onNotifyToast('تم نسخ الآية الكريمة.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      onNotifyToast('تعذر النسخ التلقائي.');
    }
  }

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${ayah?.surahName} - آية ${ayah?.numberInSurah}`,
          text: formattedShareText,
        });
        return;
      } catch {
        // User cancelled or unsupported; fallback to copy
      }
    }
    await handleCopy();
  }

  const activeEditionMeta =
    TAFSIR_EDITIONS.find((e) => e.id === edition) || TAFSIR_EDITIONS[0];

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`تفسير الآية ${ayah.numberInSurah} من ${ayah.surahName}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[90dvh] overflow-y-auto rounded-t-[26px] sm:rounded-[24px] bg-[#0e1411] border border-[#2d3e34] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.85)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="text-[11px] font-semibold text-[#c9ad72]">
              {ayah.surahName} • الآية {toArabicDigits(ayah.numberInSurah)}
            </span>
            <p className="text-[11px] text-[#8ea095] mt-0.5 tabular-nums">
              الجزء {toArabicDigits(ayah.juz)} • صفحة {toArabicDigits(ayah.page)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة التفسير"
            className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#223129] bg-[#131b17] text-[#9eb0a5] grid place-items-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Full Uthmani Ayah Text */}
        <div className="rounded-[18px] border border-[#3a311e] bg-gradient-to-b from-[#16140d] to-[#101512] p-4">
          <p className="font-mushaf text-[24px] leading-[2.15] text-[#f5f2e8] text-right">
            {ayah.text}{' '}
            <span className="text-[#c9ad72] text-[20px]">
              ﴿{toArabicDigits(ayah.numberInSurah)}﴾
            </span>
          </p>

          {(ayah.translationText || tafsirData?.translationText) && (
            <div className="mt-3 pt-3 border-t border-white/10 text-left" dir="ltr">
              <p className="text-[12px] leading-[1.7] text-[#b4c2b9]">
                {ayah.translationText || tafsirData?.translationText}
              </p>
              <span className="block text-[10px] text-[#7f9287] mt-1">
                Translation: Sahih International
              </span>
            </div>
          )}
        </div>

        {/* Quick Ayah Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => onTogglePlayAyah(ayah)}
            className={`min-h-[44px] px-2.5 rounded-[12px] border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              isPlayingThisAyah
                ? 'bg-[#1a3e2e] border-[#3d7c5c] text-[#9de3be]'
                : 'bg-[#131b17] border-[#23322a] text-[#dce5df]'
            }`}
          >
            {audioLoading && isPlayingThisAyah ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : isPlayingThisAyah ? (
              <Pause size={14} />
            ) : (
              <Play size={14} />
            )}
            <span>{isPlayingThisAyah ? 'إيقاف' : 'استماع'}</span>
          </button>

          <button
            type="button"
            onClick={() => void onToggleFavorite(ayah)}
            className={`min-h-[44px] px-2.5 rounded-[12px] border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              isFavorite
                ? 'bg-[#281b1c] border-[#5f3338] text-[#ea8d8d]'
                : 'bg-[#131b17] border-[#23322a] text-[#dce5df]'
            }`}
          >
            <Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} />
            <span>{isFavorite ? 'بالمفضلة' : 'مفضلة'}</span>
          </button>

          <button
            type="button"
            onClick={() => setBookmarkNoteOpen((prev) => !prev)}
            className={`min-h-[44px] px-2.5 rounded-[12px] border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              isBookmarked
                ? 'bg-[#2a2315] border-[#665430] text-[#e7ca88]'
                : 'bg-[#131b17] border-[#23322a] text-[#dce5df]'
            }`}
          >
            <Bookmark size={14} fill={isBookmarked ? 'currentColor' : 'none'} />
            <span>{isBookmarked ? 'علامة جديدة' : 'إضافة علامة'}</span>
          </button>

          <button
            type="button"
            onClick={() => void onMarkLastRead(ayah)}
            className="min-h-[44px] px-2.5 rounded-[12px] border border-[#23322a] bg-[#131b17] text-[#a8c8b3] text-[11px] font-semibold flex items-center justify-center gap-1.5"
          >
            <MapPin size={14} />
            <span>آخر قراءة</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="min-h-[44px] px-2.5 rounded-[12px] border border-[#23322a] bg-[#131b17] text-[#dce5df] text-[11px] font-semibold flex items-center justify-center gap-1.5"
          >
            {copied ? <Check size={14} className="text-[#55c69a]" /> : <Copy size={14} />}
            <span>{copied ? 'تم النسخ' : 'نسخ'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[44px] px-2.5 rounded-[12px] border border-[#23322a] bg-[#131b17] text-[#dce5df] text-[11px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Share2 size={14} />
            <span>مشاركة</span>
          </button>
        </div>

        {/* Bookmark Drawer */}
        {bookmarkNoteOpen && (
          <div className="rounded-[16px] border border-[#3e331e] bg-[#15130d] p-3.5 space-y-2.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#d6be86] mb-1">
                اسم العلامة المرجعية
              </label>
              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="مثال: ورد التلاوة — صفحة ٤٢"
                maxLength={100}
                className="w-full h-11 px-3 rounded-[10px] border border-[#2f291c] bg-[#0e0d09] text-[12px] text-[#f1f2ec] placeholder:text-[#6f6653] focus:outline-none focus:border-[#c9ad72]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#d6be86] mb-1">
                ملاحظة أو تدبر (اختياري)
              </label>
              <input
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="مثال: وقف عندها في ورد الفجر..."
                maxLength={300}
                className="w-full h-11 px-3 rounded-[10px] border border-[#2f291c] bg-[#0e0d09] text-[12px] text-[#f1f2ec] placeholder:text-[#6f6653] focus:outline-none focus:border-[#c9ad72]"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onSaveBookmark(ayah, {
                    title: titleInput,
                    note: noteInput,
                  });
                  setBookmarkNoteOpen(false);
                }}
                className="flex-1 min-h-[42px] rounded-[10px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold"
              >
                حفظ العلامة المرجعية
              </button>
              {isBookmarked && (
                <button
                  type="button"
                  onClick={async () => {
                    await onRemoveBookmark(ayah);
                    setBookmarkNoteOpen(false);
                  }}
                  className="min-h-[42px] px-3 rounded-[10px] border border-[#4a2629] bg-[#1e1214] text-[#ea8d8d] text-[11px] font-semibold"
                >
                  حذف علامات الآية
                </button>
              )}
            </div>
          </div>
        )}

        {/* Tafsir Book Selector */}
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[#55c69a]">
              <BookOpenText size={16} />
              <h3 className="text-[13px] font-bold text-[#f1f2ec]">تفسير الآية</h3>
            </div>
            <span className="text-[10px] text-[#8da095]">اختر كتاب التفسير</span>
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {TAFSIR_EDITIONS.map((item) => {
              const active = edition === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setEdition(item.id);
                    onChangeTafsirEdition(item.id);
                  }}
                  className={`min-h-[40px] px-3.5 rounded-[11px] text-[11px] font-semibold whitespace-nowrap border transition-colors ${
                    active
                      ? 'bg-[#2a2315] border-[#c9ad72] text-[#f0d89d]'
                      : 'bg-[#121915] border-[#223029] text-[#9eb0a5] hover:text-[#eef3ef]'
                  }`}
                >
                  {item.shortName}
                </button>
              );
            })}
          </div>

          {/* Tafsir Card */}
          <div className="rounded-[18px] border border-[#23322a] bg-[#0b100d] p-4 space-y-3">
            <div className="border-b border-[#1c2821] pb-2.5">
              <b className="block text-[12px] font-bold text-[#c9ad72]">
                {tafsirData?.bookName || activeEditionMeta.name}
              </b>
              <small className="block text-[10px] text-[#8ea095] mt-0.5">
                {tafsirData?.author || activeEditionMeta.author}
              </small>
            </div>

            {tafsirLoading ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-[#55c69a]">
                <LoaderCircle size={22} className="animate-spin" />
                <span className="text-[11px] text-[#9eb0a5]">
                  جاري جلب التفسير من المصدر المعتمد...
                </span>
              </div>
            ) : tafsirError ? (
              <div className="rounded-[12px] border border-[#4a2b2d] bg-[#1b1113] p-3.5 text-[12px] text-[#e7a1a1] leading-[1.75]">
                {tafsirError}
              </div>
            ) : tafsirData?.available && tafsirData.text ? (
              <p className="text-[13px] leading-[2] text-[#e4ece7] whitespace-pre-line">
                {tafsirData.text}
              </p>
            ) : (
              <div className="rounded-[12px] border border-[#3a311e] bg-[#15130d] p-3.5 text-[12px] text-[#d6be86] leading-[1.8]">
                {tafsirData?.message ||
                  'لم يتوفر نص التفسير لهذه الآية من المصدر المعتمد حالياً.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
