import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import type { Post } from '../types';
import {
  saveLastPostReading,
  type LastPostReadingProgress,
} from '../utils/readingProgress';
import { splitPostIntoPages } from '../utils/storyPages';
import { CustomSelectSheet } from './CustomSelectSheet';

interface PostReaderModalProps {
  post: Post | null;
  userKey: string;
  isFavorite: boolean;
  onClose: () => void;
  onToggleFavorite: (id: string) => void;
  onCopy: (post: Post) => void;
  onReadingProgress?: (progress: LastPostReadingProgress) => void;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

function getSavedStoryPage(postId: string | undefined): number {
  if (!postId) return 0;
  try {
    const raw = localStorage.getItem(`zad_story_page_${postId}`);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function cleanPageHeading(heading: string | null): string {
  if (!heading) return '';
  return heading.replace(/^الصفحة\s+[\u0660-\u0669\d]+\s*:\s*/u, '').trim();
}

export const PostReaderModal: React.FC<PostReaderModalProps> = ({
  post,
  userKey,
  isFavorite,
  onClose,
  onToggleFavorite,
  onCopy,
  onReadingProgress,
}) => {
  const [fontSize, setFontSize] = useState(21);
  const [pageIndex, setPageIndex] = useState(0);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);

  const pages = useMemo(
    () => (post ? splitPostIntoPages(post.body) : []),
    [post]
  );

  const pageOptions = useMemo(
    () =>
      pages.map((p, idx) => {
        const cleanTitle = cleanPageHeading(p.heading);
        return {
          value: String(idx),
          label: cleanTitle
            ? `صفحة ${toArDigits(idx + 1)} — ${cleanTitle}`
            : `صفحة ${toArDigits(idx + 1)} من ${toArDigits(pages.length)}`,
        };
      }),
    [pages]
  );

  useEffect(() => {
    if (!post?.id) {
      setPageIndex(0);
      return;
    }
    const saved = getSavedStoryPage(post.id);
    const clamped = Math.min(saved, Math.max(0, pages.length - 1));
    setPageIndex(clamped);
  }, [post?.id, pages.length]);

  useEffect(() => {
    if (!post?.id) return;
    const clamped = Math.min(pageIndex, Math.max(0, pages.length - 1));
    const current = pages[clamped];
    const saved = saveLastPostReading(
      userKey,
      post,
      clamped,
      pages.length || 1,
      current?.heading ? cleanPageHeading(current.heading) : null
    );
    onReadingProgress?.(saved);
  }, [pageIndex, post, userKey, pages, onReadingProgress]);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [pageIndex, post?.id]);

  if (!post) return null;

  const safeIndex = Math.min(pageIndex, Math.max(0, pages.length - 1));
  const currentPage = pages[safeIndex] || {
    pageNumber: 1,
    heading: null,
    text: post.body,
  };
  const isMultiPage = pages.length > 1;
  const hasPrev = safeIndex > 0;
  const hasNext = safeIndex < pages.length - 1;
  const cleanHeading = cleanPageHeading(currentPage.heading);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={post.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[480px] max-h-[92dvh] rounded-t-[28px] bg-gradient-to-b from-[#131c18] to-[#0b0f0d] border-t border-x border-[#26352d] p-5 pb-6 flex flex-col shadow-[0_-20px_60px_rgba(0,0,0,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#324239] mx-auto mb-3.5 shrink-0" />

        {/* Clean Header */}
        <div className="flex items-start justify-between gap-3 mb-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#55c69a] mb-1">
              <span className="font-semibold">{post.category}</span>
              {isMultiPage && (
                <>
                  <span aria-hidden="true" className="text-[#56665d]">
                    ·
                  </span>
                  <span className="text-[#f0d89d] font-bold">
                    صفحة {toArDigits(safeIndex + 1)} من {toArDigits(pages.length)}
                  </span>
                </>
              )}
              {post.reference && (
                <>
                  <span aria-hidden="true" className="text-[#56665d]">
                    ·
                  </span>
                  <span className="text-[#c9ad72]">{post.reference}</span>
                </>
              )}
            </div>
            <h2 className="text-[17px] font-bold text-[#f1f2ec] leading-snug">
              {post.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[42px] min-h-[42px] rounded-[12px] border border-[#233029] bg-[#0f1613] text-[#9eb0a5] grid place-items-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Minimal Toolbar: Font size + Themed Page Picker Sheet */}
        <div className="flex items-center gap-2 mb-3 shrink-0">
          {isMultiPage && (
            <div className="flex-1 min-w-0">
              <CustomSelectSheet
                value={String(safeIndex)}
                options={pageOptions}
                onChange={(val) => setPageIndex(Number(val))}
                title="فهرس صفحات القصة"
                subtitle={post.title}
                searchPlaceholder="ابحث برقم الصفحة أو عنوان الفصل..."
                icon={<BookOpen size={14} />}
                triggerLabel={
                  cleanHeading
                    ? `ص ${toArDigits(safeIndex + 1)}: ${cleanHeading}`
                    : `صفحة ${toArDigits(safeIndex + 1)} من ${toArDigits(pages.length)}`
                }
                triggerClassName="w-full min-h-[42px] px-3 rounded-[12px] border border-[#2c3c33] bg-[#0c1310] hover:border-[#c9ad72]/70 text-[12px] font-semibold text-[#f0d89d]"
              />
            </div>
          )}

          <div
            className={`flex items-center gap-1 rounded-[12px] bg-[#090e0c] border border-[#1d2822] px-1.5 py-1 shrink-0 ${
              !isMultiPage ? 'w-full justify-between px-3' : ''
            }`}
          >
            {!isMultiPage && (
              <span className="text-[11px] text-[#9eb0a5]">حجم الخط</span>
            )}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(17, s - 2))}
                aria-label="تصغير الخط"
                className="min-w-[34px] min-h-[34px] rounded-[8px] bg-[#141d19] text-[#d5ded6] grid place-items-center"
              >
                <Minus size={14} />
              </button>
              <span className="text-[11px] text-[#c9ad72] w-6 text-center tabular-nums">
                {toArDigits(fontSize)}
              </span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(30, s + 2))}
                aria-label="تكبير الخط"
                className="min-w-[34px] min-h-[34px] rounded-[8px] bg-[#141d19] text-[#d5ded6] grid place-items-center"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Story Page Content */}
        <div
          ref={scrollBodyRef}
          className="overflow-y-auto flex-1 rounded-[18px] border border-[#222f28] bg-[#0b100e] p-4 space-y-3"
        >
          {currentPage.heading && (
            <div className="pb-2 border-b border-[#c9ad72]/25">
              <h3 className="text-[14px] font-bold text-[#f0d89d]">
                {currentPage.heading}
              </h3>
            </div>
          )}
          <p
            className="font-amiri text-[#eef3ee] leading-[2.05] whitespace-pre-line"
            style={{ fontSize: `${fontSize}px` }}
          >
            {currentPage.text}
          </p>
        </div>

        {/* Simple, Clean Footer */}
        <div className="mt-3.5 pt-3 border-t border-[#1e2a23] flex items-center gap-2 shrink-0">
          {isMultiPage ? (
            <>
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && setPageIndex((i) => i - 1)}
                className="flex-1 min-h-[44px] px-3 rounded-[12px] border border-[#26352d] bg-[#121a16] text-[#e4ece7] text-[12px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <ChevronRight size={15} />
                <span>السابقة</span>
              </button>

              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && setPageIndex((i) => i + 1)}
                className="flex-1 min-h-[44px] px-3 rounded-[12px] border border-[#4c3e24] bg-[#1e1910] text-[#f0d89d] text-[12px] font-bold flex items-center justify-center gap-1 disabled:opacity-40"
              >
                <span>التالية</span>
                <ChevronLeft size={15} />
              </button>
            </>
          ) : null}

          <button
            type="button"
            onClick={() =>
              onCopy(
                isMultiPage
                  ? {
                      ...post,
                      body: `${
                        currentPage.heading ? currentPage.heading + '\n\n' : ''
                      }${currentPage.text}`,
                    }
                  : post
              )
            }
            aria-label={isMultiPage ? 'نسخ هذه الصفحة' : 'نسخ النص'}
            className={`${
              isMultiPage ? 'min-w-[44px] px-3' : 'flex-1 px-3'
            } min-h-[44px] rounded-[12px] border border-[#26352d] bg-[#121a16] text-[#d9e3dc] text-[12px] font-semibold flex items-center justify-center gap-1.5`}
          >
            <Copy size={15} />
            {!isMultiPage && <span>نسخ النص</span>}
          </button>

          <button
            type="button"
            onClick={() => onToggleFavorite(post.id)}
            aria-label={isFavorite ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
            className={`${
              isMultiPage ? 'min-w-[44px] px-3' : 'flex-1 px-3'
            } min-h-[44px] rounded-[12px] text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
              isFavorite
                ? 'bg-[#361b22] border border-[#612d38] text-[#f0a8b4]'
                : 'bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white'
            }`}
          >
            <Heart size={15} fill={isFavorite ? 'currentColor' : 'none'} />
            {!isMultiPage && (
              <span>{isFavorite ? 'محفوظ' : 'حفظ في المفضلة'}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
