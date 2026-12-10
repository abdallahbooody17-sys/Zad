import { Bookmark, Heart, MapPin, Trash2 } from 'lucide-react';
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
  onOpenLocation: (surahNumber: number, ayahNumber: number) => void;
  onRemoveBookmark: (surahNumber: number, ayahNumber: number) => Promise<void>;
  onRemoveFavorite: (favorite: QuranFavorite) => Promise<void>;
}

export function QuranSavedView({
  progress,
  bookmarks,
  favorites,
  onOpenLocation,
  onRemoveBookmark,
  onRemoveFavorite,
}: QuranSavedViewProps) {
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
            <span className="text-[10px] text-[#b4a682]">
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
                onOpenLocation(progress.surah_number, progress.ayah_number)
              }
              className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold"
            >
              متابعة القراءة من آخر آية
            </button>
          </>
        ) : (
          <p className="text-[12px] text-[#95a49b] leading-[1.8]">
            لم يتم تحديد موضع قراءة بعد. افتح أي سورة واضغط على أي آية ثم اختر
            «آخر قراءة» لحفظ موضعك والعودة إليه دائماً.
          </p>
        )}
      </section>

      {/* 2. Bookmarks */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[#c9ad72]">
            <Bookmark size={16} />
            <h2 className="text-[14px] font-bold text-[#f1f2ec]">
              العلامات المرجعية
            </h2>
          </div>
          <span className="text-[11px] text-[#8ea095] tabular-nums">
            {toArabicDigits(bookmarks.length)} علامة
          </span>
        </div>

        {bookmarks.length === 0 ? (
          <div className="rounded-[16px] border border-[#1f2b25] bg-[#101613] py-7 text-center text-[12px] text-[#84958b]">
            لا توجد علامات مرجعية محفوظة حتى الآن.
          </div>
        ) : (
          <div className="space-y-2.5">
            {bookmarks.map((bm) => (
              <div
                key={`${bm.surah_number}:${bm.ayah_number}`}
                className="rounded-[16px] border border-[#23322a] bg-[#101613] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenLocation(bm.surah_number, bm.ayah_number)
                    }
                    className="text-right min-h-[36px]"
                  >
                    <b className="text-[12px] font-bold text-[#e7ca88]">
                      {bm.surah_name} • الآية {toArabicDigits(bm.ayah_number)}
                    </b>
                    <span className="block text-[10px] text-[#84958b]">
                      الجزء {toArabicDigits(bm.juz_number)} • صفحة{' '}
                      {toArabicDigits(bm.page_number)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onRemoveBookmark(bm.surah_number, bm.ayah_number)
                    }
                    aria-label="حذف العلامة"
                    className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#322124] bg-[#191214] text-[#d88484] grid place-items-center"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onOpenLocation(bm.surah_number, bm.ayah_number)
                  }
                  className="w-full text-right"
                >
                  <p className="font-mushaf text-[18px] leading-[1.95] text-[#f1f2ec]">
                    {bm.ayah_text}
                  </p>
                </button>

                {bm.note && (
                  <p className="rounded-[10px] border border-[#2f291c] bg-[#14120c] px-3 py-2 text-[11px] text-[#d6be86]">
                    {bm.note}
                  </p>
                )}
              </div>
            ))}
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
                      onOpenLocation(fav.surah_number, fav.ayah_number)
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
                    className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#322124] bg-[#191214] text-[#d88484] grid place-items-center"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onOpenLocation(fav.surah_number, fav.ayah_number)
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
