import { useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  Heart,
  MapPin,
  Trash2,
  X,
} from 'lucide-react';
import type {
  QuranBookmark,
  QuranFavorite,
  QuranReadingProgress,
} from '../../types';
import { toArabicDigits } from './QuranUtils';

interface QuranSavedViewProps {
  progress: QuranReadingProgress | null;
  bookmarks: QuranBookmark[];
  favorites: QuranFavorite[];
  onOpenPageLocation: (
    pageNumber: number,
    highlight?: { surahNumber: number; ayahNumber: number }
  ) => void;
  onUpdateBookmark: (
    id: string,
    patch: { title?: string | null; note?: string | null }
  ) => Promise<void>;
  onRemoveBookmarkById: (id: string) => Promise<void>;
  onRemoveFavorite: (favorite: QuranFavorite) => Promise<void>;
}

export function QuranSavedView({
  progress,
  bookmarks,
  favorites,
  onOpenPageLocation,
  onUpdateBookmark,
  onRemoveBookmarkById,
  onRemoveFavorite,
}: QuranSavedViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNote, setEditNote] = useState('');

  function startEdit(bm: QuranBookmark) {
    setEditingId(bm.id);
    setEditTitle(
      bm.title ||
        `صفحة ${toArabicDigits(bm.page_number)} — ${bm.surah_name} (${toArabicDigits(
          bm.ayah_number
        )})`
    );
    setEditNote(bm.note || '');
  }

  async function saveEdit(id: string) {
    await onUpdateBookmark(id, {
      title: editTitle.trim() || null,
      note: editNote.trim() || null,
    });
    setEditingId(null);
  }

  return (
    <div className="space-y-5">
      {/* 1. Last Reading Position */}
      <section className="rounded-[20px] border border-[#4a3e25] bg-gradient-to-l from-[#1a160e] to-[#0f1512] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[#c9ad72]">
            <MapPin size={16} />
            <h2 className="text-[13px] font-bold text-[#f4ead5]">
              آخر موضع للقراءة
            </h2>
          </div>
          {progress && (
            <span className="text-[11px] font-bold text-[#e7ca88]">
              صفحة {toArabicDigits(progress.page_number)}
            </span>
          )}
        </div>

        {progress ? (
          <>
            <div className="space-y-1">
              <b className="block font-amiri text-[20px] text-[#f5f2e8]">
                {progress.surah_name} — الآية {toArabicDigits(progress.ayah_number)}
              </b>
              {progress.ayah_text_preview && (
                <p className="font-mushaf text-[16px] leading-[1.9] text-[#c5cec7] line-clamp-2">
                  {progress.ayah_text_preview}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                onOpenPageLocation(progress.page_number || 1, {
                  surahNumber: progress.surah_number,
                  ayahNumber: progress.ayah_number,
                })
              }
              className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold"
            >
              متابعة القراءة (صفحة {toArabicDigits(progress.page_number)})
            </button>
          </>
        ) : (
          <p className="text-[12px] text-[#95a49b] leading-[1.8]">
            يتم حفظ آخر صفحة وصلت إليها تلقائياً أثناء تصفح المصحف الشريف، كما
            يمكنك حفظ موضع آية محددة من نافذة الآية.
          </p>
        )}
      </section>

      {/* 2. Saved Bookmarks (علاماتي) */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#c9ad72]">
            <Bookmark size={16} />
            <h2 className="text-[14px] font-bold text-[#f1f2ec]">
              علاماتي المرجعية
            </h2>
          </div>
          <span className="text-[11px] text-[#8ea095] tabular-nums">
            {toArabicDigits(bookmarks.length)} علامة
          </span>
        </div>

        {bookmarks.length === 0 ? (
          <div className="rounded-[16px] border border-[#1f2b25] bg-[#101613] py-8 px-4 text-center space-y-1.5">
            <p className="text-[12px] font-semibold text-[#c7d4cc]">
              لا توجد علامات مرجعية محفوظة حتى الآن
            </p>
            <p className="text-[11px] text-[#84958b]">
              اضغط على زر «إضافة علامة» داخل المصحف لحفظ الصفحة أو الآية والعودة
              إليها في أي وقت.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {bookmarks.map((bm) => {
              const isEditing = editingId === bm.id;
              const displayTitle =
                bm.title ||
                `صفحة ${toArabicDigits(bm.page_number)} — ${bm.surah_name}`;

              return (
                <div
                  key={bm.id}
                  className="rounded-[16px] border border-[#2a3327] bg-[#101613] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenPageLocation(bm.page_number || 1, {
                          surahNumber: bm.surah_number,
                          ayahNumber: bm.ayah_number,
                        })
                      }
                      className="text-right min-w-0 flex-1"
                    >
                      <b className="block text-[13px] font-bold text-[#f0d89d] truncate">
                        {displayTitle}
                      </b>
                      <span className="block text-[11px] text-[#8ea095] mt-0.5">
                        صفحة {toArabicDigits(bm.page_number)} • {bm.surah_name} •
                        الآية {toArabicDigits(bm.ayah_number)} • الجزء{' '}
                        {toArabicDigits(bm.juz_number)}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          isEditing ? setEditingId(null) : startEdit(bm)
                        }
                        aria-label="تعديل اسم العلامة"
                        title="تعديل اسم العلامة"
                        className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#2d382e] bg-[#141d18] text-[#c9ad72] grid place-items-center"
                      >
                        {isEditing ? <X size={14} /> : <Edit3 size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onRemoveBookmarkById(bm.id)}
                        aria-label="حذف العلامة"
                        title="حذف العلامة"
                        className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#322124] bg-[#191214] text-[#d88484] grid place-items-center"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="rounded-[12px] border border-[#3b3320] bg-[#15130d] p-3 space-y-2">
                      <div>
                        <label className="block text-[10px] text-[#cbb788] mb-1">
                          اسم العلامة
                        </label>
                        <input
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          maxLength={100}
                          placeholder="مثال: ورد الفجر — سورة البقرة"
                          className="w-full h-10 px-2.5 rounded-[9px] border border-[#2f291c] bg-[#0e0d09] text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#c9ad72]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-[#cbb788] mb-1">
                          ملاحظة (اختياري)
                        </label>
                        <input
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          maxLength={300}
                          placeholder="ملاحظة أو تدبر..."
                          className="w-full h-10 px-2.5 rounded-[9px] border border-[#2f291c] bg-[#0e0d09] text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#c9ad72]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => void saveEdit(bm.id)}
                        className="w-full min-h-[38px] rounded-[9px] bg-[#247656] text-white text-[11px] font-bold flex items-center justify-center gap-1"
                      >
                        <Check size={14} />
                        <span>حفظ التعديل</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPageLocation(bm.page_number || 1, {
                            surahNumber: bm.surah_number,
                            ayahNumber: bm.ayah_number,
                          })
                        }
                        className="w-full text-right"
                      >
                        <p className="font-mushaf text-[17px] leading-[1.95] text-[#f1f2ec] line-clamp-2">
                          {bm.ayah_text}
                        </p>
                      </button>

                      {bm.note && (
                        <p className="rounded-[10px] border border-[#2f291c] bg-[#14120c] px-3 py-2 text-[11px] text-[#d6be86]">
                          {bm.note}
                        </p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Favorite Ayahs */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#ea8d8d]">
            <Heart size={16} />
            <h2 className="text-[14px] font-bold text-[#f1f2ec]">
              الآيات المفضلة
            </h2>
          </div>
          <span className="text-[11px] text-[#8ea095] tabular-nums">
            {toArabicDigits(favorites.length)} آية
          </span>
        </div>

        {favorites.length === 0 ? (
          <div className="rounded-[16px] border border-[#1f2b25] bg-[#101613] py-7 text-center text-[12px] text-[#84958b]">
            اضغط على أي آية أثناء القراءة لإضافتها إلى المفضلة.
          </div>
        ) : (
          <div className="space-y-2.5">
            {favorites.map((fav) => (
              <div
                key={`${fav.surah_number}:${fav.ayah_number}`}
                className="rounded-[16px] border border-[#23322a] bg-[#101613] p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPageLocation(fav.page_number || 1, {
                        surahNumber: fav.surah_number,
                        ayahNumber: fav.ayah_number,
                      })
                    }
                    className="text-right min-h-[36px]"
                  >
                    <b className="text-[12px] font-bold text-[#55c69a]">
                      {fav.surah_name} • الآية {toArabicDigits(fav.ayah_number)}
                    </b>
                    <span className="block text-[10px] text-[#84958b]">
                      صفحة {toArabicDigits(fav.page_number)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRemoveFavorite(fav)}
                    aria-label="إزالة من المفضلة"
                    className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#322124] bg-[#191214] text-[#d88484] grid place-items-center"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenPageLocation(fav.page_number || 1, {
                      surahNumber: fav.surah_number,
                      ayahNumber: fav.ayah_number,
                    })
                  }
                  className="w-full text-right"
                >
                  <p className="font-mushaf text-[18px] leading-[1.95] text-[#f1f2ec]">
                    {fav.ayah_text}
                  </p>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
