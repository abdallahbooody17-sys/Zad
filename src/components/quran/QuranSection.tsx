import { useCallback, useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Compass,
  LoaderCircle,
  MapPin,
  Search,
} from 'lucide-react';
import { useQuranAudio } from '../../hooks/useQuranAudio';
import {
  useQuranData,
  type QuranSegmentResponse,
} from '../../hooks/useQuranData';
import type {
  QuranAyah,
  QuranFavorite,
  QuranReaderMode,
  QuranSearchMatch,
  QuranUserSettings,
} from '../../types';
import { AyahDetailModal } from './AyahDetailModal';
import { QuranIndexView } from './QuranIndexView';
import { QuranReaderView } from './QuranReaderView';
import { QuranSavedView } from './QuranSavedView';
import { QuranSearchView } from './QuranSearchView';
import { toArabicDigits } from './QuranUtils';

type QuranSectionTab = 'reader' | 'index' | 'search' | 'saved';

interface QuranSectionProps {
  userKey: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  initialJump?: { surah: number; ayah?: number } | null;
  onNotifyToast: (msg: string) => void;
  onProgressSaved?: () => void;
}

export function QuranSection({
  userKey,
  getAuthHeaders,
  initialJump,
  onNotifyToast,
  onProgressSaved,
}: QuranSectionProps) {
  const quran = useQuranData(userKey, getAuthHeaders);
  const audio = useQuranAudio(quran.settings.preferred_reciter);

  const [activeTab, setActiveTab] = useState<QuranSectionTab>('reader');
  const [readerMode, setReaderMode] = useState<QuranReaderMode>('surah');
  const [readerValue, setReaderValue] = useState<number>(1);
  const [highlightAyah, setHighlightAyah] = useState<{
    surahNumber: number;
    ayahNumber: number;
  } | null>(null);

  const [segment, setSegment] = useState<QuranSegmentResponse | null>(null);
  const [segmentLoading, setSegmentLoading] = useState(true);
  const [segmentError, setSegmentError] = useState<string | null>(null);

  const [selectedAyah, setSelectedAyah] = useState<QuranAyah | null>(null);
  const [appliedInitialRestore, setAppliedInitialRestore] = useState(false);

  // Restore last reading position on first load unless deep-linked
  useEffect(() => {
    if (appliedInitialRestore) return;
    if (initialJump && initialJump.surah >= 1 && initialJump.surah <= 114) {
      setReaderMode('surah');
      setReaderValue(initialJump.surah);
      if (initialJump.ayah) {
        setHighlightAyah({
          surahNumber: initialJump.surah,
          ayahNumber: initialJump.ayah,
        });
      }
      setActiveTab('reader');
      setAppliedInitialRestore(true);
      return;
    }
    if (quran.progress) {
      setReaderMode('surah');
      setReaderValue(quran.progress.surah_number);
      setHighlightAyah({
        surahNumber: quran.progress.surah_number,
        ayahNumber: quran.progress.ayah_number,
      });
    }
    setAppliedInitialRestore(true);
  }, [initialJump, quran.progress, appliedInitialRestore]);

  const loadCurrentSegment = useCallback(async () => {
    setSegmentLoading(true);
    setSegmentError(null);
    try {
      const data = await quran.readSegment(
        readerMode,
        readerValue,
        quran.settings.show_translation
      );
      setSegment(data);
    } catch (err: unknown) {
      setSegmentError(
        err instanceof Error
          ? err.message
          : 'تعذر تحميل النص القرآني. تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setSegmentLoading(false);
    }
  }, [
    quran.readSegment,
    readerMode,
    readerValue,
    quran.settings.show_translation,
  ]);

  useEffect(() => {
    void loadCurrentSegment();
  }, [loadCurrentSegment]);

  function openSegment(
    mode: QuranReaderMode,
    value: number,
    highlight?: { surahNumber: number; ayahNumber: number }
  ) {
    setReaderMode(mode);
    setReaderValue(value);
    setHighlightAyah(highlight ?? null);
    setActiveTab('reader');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function openFromSearchMatch(match: QuranSearchMatch) {
    openSegment('surah', match.surahNumber, {
      surahNumber: match.surahNumber,
      ayahNumber: match.numberInSurah,
    });
  }

  function handleUpdateSettings(partial: Partial<QuranUserSettings>) {
    void quran.updateSettings(partial);
  }

  const selectedKey = selectedAyah
    ? `${selectedAyah.surahNumber}:${selectedAyah.numberInSurah}`
    : '';
  const selectedBookmark = selectedKey
    ? quran.bookmarkMap.get(selectedKey)
    : undefined;

  return (
    <section className="space-y-4 pb-6">
      {/* Ornate Header Card */}
      <div className="rounded-[24px] border border-[#4c3e24] bg-[radial-gradient(circle_at_15%_15%,rgba(201,173,114,0.18),transparent_55%),linear-gradient(135deg,#17140d,#0b1310_72%)] p-4.5 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="text-[11px] font-semibold text-[#c9ad72]">
              المصحف الشريف المرتل والمفسر
            </span>
            <h1 className="font-amiri text-[26px] font-bold text-[#f5f2e8] leading-snug">
              القرآن الكريم
            </h1>
            <p className="text-[11px] text-[#9eb0a5]">
              بالرسم العثماني الصحيح • ١١٤ سورة • ٣٠ جزءاً • ٦٠٤ صفحات
            </p>
          </div>
          <span className="w-11 h-11 rounded-[14px] bg-[#211c11] border border-[#564628] text-[#c9ad72] grid place-items-center shrink-0">
            <BookOpen size={20} />
          </span>
        </div>

        {/* Resume Last Read Pill Banner */}
        {quran.progress && (
          <button
            type="button"
            onClick={() =>
              openSegment('surah', quran.progress!.surah_number, {
                surahNumber: quran.progress!.surah_number,
                ayahNumber: quran.progress!.ayah_number,
              })
            }
            className="w-full min-h-[44px] rounded-[14px] border border-[#2d5843] bg-[#12261c]/90 hover:bg-[#173124] px-3.5 py-2 flex items-center justify-between gap-2 text-right transition-colors"
          >
            <div className="flex items-center gap-2 min-w-0">
              <MapPin size={15} className="text-[#55c69a] shrink-0" />
              <span className="text-[11px] font-semibold text-[#dbf3e3] truncate">
                متابعة القراءة: {quran.progress.surah_name} — الآية{' '}
                {toArabicDigits(quran.progress.ayah_number)}
              </span>
            </div>
            <span className="text-[10px] font-bold text-[#c9ad72] shrink-0">
              متابعة
            </span>
          </button>
        )}
      </div>

      {/* Sub-Section Navigation */}
      <div className="grid grid-cols-4 gap-1.5 bg-[#0e1411] border border-[#1f2c25] rounded-[16px] p-1">
        {[
          { id: 'reader' as const, label: 'المصحف', icon: <BookOpen size={14} /> },
          { id: 'index' as const, label: 'الفهرس', icon: <Compass size={14} /> },
          { id: 'search' as const, label: 'البحث', icon: <Search size={14} /> },
          {
            id: 'saved' as const,
            label: 'المحفوظات',
            icon: <BookMarked size={14} />,
          },
        ].map((tabItem) => {
          const active = activeTab === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => setActiveTab(tabItem.id)}
              className={`min-h-[44px] rounded-[12px] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#1a3a2b] border border-[#3a7558] text-[#e5f5ec]'
                  : 'text-[#8ea095] hover:text-[#e5ece7]'
              }`}
            >
              {tabItem.icon}
              <span>{tabItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Meta Loading / Error Guard for Index & Reader */}
      {quran.metaLoading && !quran.meta ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2.5 text-[#55c69a]">
          <LoaderCircle size={24} className="animate-spin" />
          <span className="text-[12px] text-[#9eb0a5]">
            جاري تجهيز فهرس المصحف الشريف...
          </span>
        </div>
      ) : quran.metaError && !quran.meta ? (
        <div className="rounded-[18px] border border-[#543034] bg-[#1c1113] p-5 text-center space-y-3">
          <p className="text-[12px] text-[#eba0a0]">{quran.metaError}</p>
          <button
            type="button"
            onClick={() => void quran.reloadMeta()}
            className="min-h-[44px] px-5 rounded-[12px] bg-[#2a2315] border border-[#c9ad72] text-[#f0d89d] text-[12px] font-bold"
          >
            إعادة التحميل
          </button>
        </div>
      ) : (
        quran.meta && (
          <>
            {activeTab === 'reader' && (
              <QuranReaderView
                meta={quran.meta}
                segment={segment}
                loading={segmentLoading}
                error={segmentError}
                mode={readerMode}
                value={readerValue}
                highlightAyah={highlightAyah}
                settings={quran.settings}
                favoriteKeys={quran.favoriteKeys}
                bookmarkMap={quran.bookmarkMap}
                activeAudioAyah={audio.activeAyah}
                isAudioPlaying={audio.isPlaying}
                audioLoading={audio.audioLoading}
                audioError={audio.audioError}
                onRetryLoad={() => void loadCurrentSegment()}
                onNavigate={(m, v) => openSegment(m, v)}
                onSelectAyah={setSelectedAyah}
                onUpdateSettings={handleUpdateSettings}
                onSaveProgress={async (ayah) => {
                  await quran.saveProgress(ayah);
                  onNotifyToast(
                    `تم حفظ موضع القراءة: ${ayah.surahName} — آية ${toArabicDigits(
                      ayah.numberInSurah
                    )}`
                  );
                  onProgressSaved?.();
                }}
                onPlayContinuous={audio.playContinuousFromAyah}
                onTogglePlayPause={() => void audio.togglePlayPause()}
                onStopAudio={audio.stopAudio}
                onAudioNext={audio.playNext}
                onAudioPrev={audio.playPrev}
              />
            )}

            {activeTab === 'index' && (
              <QuranIndexView
                meta={quran.meta}
                onOpenSegment={(m, v, hl) => openSegment(m, v, hl)}
              />
            )}

            {activeTab === 'search' && (
              <QuranSearchView onOpenMatch={openFromSearchMatch} />
            )}

            {activeTab === 'saved' && (
              <QuranSavedView
                progress={quran.progress}
                bookmarks={quran.bookmarks}
                favorites={quran.favorites}
                onOpenLocation={(s, a) =>
                  openSegment('surah', s, { surahNumber: s, ayahNumber: a })
                }
                onRemoveBookmark={async (s, a) => {
                  await quran.removeBookmark(s, a);
                  onNotifyToast('تم حذف العلامة المرجعية.');
                }}
                onRemoveFavorite={async (fav: QuranFavorite) => {
                  await quran.toggleFavoriteAyah({
                    number: 0,
                    numberInSurah: fav.ayah_number,
                    text: fav.ayah_text,
                    juz: fav.juz_number,
                    manzil: 1,
                    page: fav.page_number,
                    ruku: 1,
                    hizbQuarter: 1,
                    sajda: false,
                    surahNumber: fav.surah_number,
                    surahName: fav.surah_name,
                  });
                  onNotifyToast('تمت إزالة الآية من المفضلة.');
                }}
              />
            )}
          </>
        )
      )}

      {/* Honest Source Attribution Footer */}
      <footer className="rounded-[14px] border border-[#1d2822] bg-[#0b0f0d] px-3.5 py-2.5 text-center text-[10px] text-[#7c8e83] leading-[1.7]">
        النص القرآني بالرسم العثماني الموثق (مصحف المدينة المنورة) • التفاسير
        منقولة بأمانة من كتب الميسر والسعدي وابن كثير والطبري والقرطبي.
      </footer>

      {/* Ayah Detail & Tafsir Modal */}
      <AyahDetailModal
        ayah={selectedAyah}
        preferredTafsir={quran.settings.preferred_tafsir}
        showTranslation={quran.settings.show_translation}
        isFavorite={selectedKey ? quran.favoriteKeys.has(selectedKey) : false}
        isBookmarked={Boolean(selectedBookmark)}
        existingNote={selectedBookmark?.note}
        isPlayingThisAyah={
          Boolean(selectedAyah) &&
          audio.activeAyah?.number === selectedAyah?.number &&
          audio.isPlaying
        }
        audioLoading={audio.audioLoading}
        onClose={() => setSelectedAyah(null)}
        onChangeTafsirEdition={(edition) =>
          handleUpdateSettings({ preferred_tafsir: edition })
        }
        onTogglePlayAyah={(ayah) => {
          if (audio.activeAyah?.number === ayah.number && audio.isPlaying) {
            void audio.togglePlayPause();
          } else {
            void audio.playSingleAyah(ayah, segment?.ayahs || [ayah]);
          }
        }}
        onToggleFavorite={async (ayah) => {
          const res = await quran.toggleFavoriteAyah(ayah);
          onNotifyToast(
            res === 'added'
              ? 'تمت إضافة الآية إلى المفضلة.'
              : 'تمت إزالة الآية من المفضلة.'
          );
        }}
        onSaveBookmark={async (ayah, note) => {
          await quran.toggleBookmark(ayah, note);
          onNotifyToast('تم حفظ العلامة المرجعية للآية.');
        }}
        onRemoveBookmark={async (ayah) => {
          await quran.removeBookmark(ayah.surahNumber, ayah.numberInSurah);
          onNotifyToast('تمت إزالة العلامة المرجعية.');
        }}
        onMarkLastRead={async (ayah) => {
          await quran.saveProgress(ayah);
          onNotifyToast(
            `تم حفظ موضع القراءة عند ${ayah.surahName} — آية ${toArabicDigits(
              ayah.numberInSurah
            )}`
          );
          onProgressSaved?.();
        }}
        onNotifyToast={onNotifyToast}
      />
    </section>
  );
}
