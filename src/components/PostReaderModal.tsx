import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Copy,
  Heart,
  Minus,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Post } from '../types';
import { splitPostIntoPages } from '../utils/storyPages';

interface PostReaderModalProps {
  post: Post | null;
  isFavorite: boolean;
  onClose: () => void;
  onToggleFavorite: (id: string) => void;
  onCopy: (post: Post) => void;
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

export const PostReaderModal: React.FC<PostReaderModalProps> = ({
  post,
  isFavorite,
  onClose,
  onToggleFavorite,
  onCopy,
}) => {
  const [fontSize, setFontSize] = useState(21);
  const [pageIndex, setPageIndex] = useState(0);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const activePagePillRef = useRef<HTMLButtonElement | null>(null);

  const pages = useMemo(
    () => (post ? splitPostIntoPages(post.body) : []),
    [post]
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
    if (post?.id && pages.length > 1) {
      try {
        localStorage.setItem(`zad_story_page_${post.id}`, String(pageIndex));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [pageIndex, post?.id, pages.length]);

  useEffect(() => {
    if (scrollBodyRef.current) {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    activePagePillRef.current?.scrollIntoView({
      inline: 'center',
      block: 'nearest',
      behavior: 'smooth',
    });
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

        {/* Font Size & Direct Chapter/Page Navigation */}
        <div className="space-y-2 mb-3 shrink-0">
          <div className="flex items-center justify-between gap-2 py-1.5 px-3 rounded-[12px] bg-[#090e0c] border border-[#1d2822]">
            <span className="text-[11px] text-[#9eb0a5]">حجم الخط</span>
            <div className="flex items-center gap-1.5">
              {isMultiPage && safeIndex > 0 && (
                <button
                  type="button"
                  onClick={() => setPageIndex(0)}
                  aria-label="العودة إلى الصفحة الأولى"
                  className="min-h-[34px] px-2.5 rounded-[9px] bg-[#141d19] border border-[#24332b] text-[#c9ad72] text-[10px] font-semibold flex items-center gap-1 ml-1"
                >
                  <RotateCcw size={12} />
                  <span>الصفحة ١</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.max(17, s - 2))}
                aria-label="تصغير الخط"
                className="min-w-[36px] min-h-[36px] rounded-[9px] bg-[#141d19] border border-[#24332b] text-[#d5ded6] grid place-items-center"
              >
                <Minus size={14} />
              </button>
              <span className="text-[11px] text-[#c9ad72] w-7 text-center tabular-nums">
                {toArDigits(fontSize)}
              </span>
              <button
                type="button"
                onClick={() => setFontSize((s) => Math.min(30, s + 2))}
                aria-label="تكبير الخط"
                className="min-w-[36px] min-h-[36px] rounded-[9px] bg-[#141d19] border border-[#24332b] text-[#d5ded6] grid place-items-center"
              >
                <Plus size={14} />
              </button>
            </div>
          </div>

          {isMultiPage && (
            <>
              <div className="flex items-center gap-2 rounded-[12px] bg-[#0c1310] border border-[#1f2c25] px-3 py-1.5">
                <BookOpen size={14} className="text-[#c9ad72] shrink-0" />
                <select
                  aria-label="الانتقال السريع بين الصفحات والفصول"
                  value={safeIndex}
                  onChange={(e) => setPageIndex(Number(e.target.value))}
                  className="w-full bg-transparent text-[12px] font-semibold text-[#eef3ee] focus:outline-none py-1"
                >
                  {pages.map((p, idx) => (
                    <option
                      key={p.pageNumber}
                      value={idx}
                      className="bg-[#0e1512] text-[#eef3ee]"
                    >
                      {p.heading
                        ? `صفحة ${toArDigits(idx + 1)} — ${p.heading.replace(/^الصفحة\s+[\u0660-\u0669\d]+\s*:\s*/u, '')}`
                        : `صفحة ${toArDigits(idx + 1)} من ${toArDigits(pages.length)}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                {pages.map((p, idx) => {
                  const active = idx === safeIndex;
                  return (
                    <button
                      key={p.pageNumber}
                      ref={active ? activePagePillRef : null}
                      type="button"
                      onClick={() => setPageIndex(idx)}
                      className={`min-h-[34px] px-3 rounded-[10px] text-[11px] font-bold whitespace-nowrap border transition-colors ${
                        active
                          ? 'bg-[#2a2315] border-[#c9ad72] text-[#f4dfb0]'
                          : 'bg-[#0e1512] border-[#1f2c25] text-[#8ea095] hover:text-[#e4ece7]'
                      }`}
                    >
                      صفحة {toArDigits(idx + 1)}
                    </button>
                  );
                })}
              </div>
            </>
          )}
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

        {/* Multi-page Book Navigation OR Copy/Save Footer */}
        <div className="mt-4 pt-3 border-t border-[#1e2a23] space-y-2.5 shrink-0">
          {isMultiPage && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={() => hasPrev && setPageIndex((i) => i - 1)}
                className="min-h-[44px] px-3 rounded-[12px] border border-[#26352d] bg-[#121a16] text-[#e4ece7] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <ChevronRight size={16} />
                <span>الصفحة السابقة</span>
              </button>

              <button
                type="button"
                disabled={!hasNext}
                onClick={() => hasNext && setPageIndex((i) => i + 1)}
                className="min-h-[44px] px-3 rounded-[12px] border border-[#4c3e24] bg-[#1e1910] text-[#f0d89d] text-[12px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-40"
              >
                <span>الصفحة التالية</span>
                <ChevronLeft size={16} />
              </button>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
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
              className="min-h-[42px] rounded-[12px] border border-[#26352d] bg-[#121a16] text-[#d9e3dc] text-[12px] font-semibold flex items-center justify-center gap-1.5"
            >
              <Copy size={14} />
              <span>{isMultiPage ? 'نسخ هذه الصفحة' : 'نسخ النص'}</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(post.id)}
              className={`min-h-[42px] rounded-[12px] text-[12px] font-semibold flex items-center justify-center gap-1.5 ${
                isFavorite
                  ? 'bg-[#361b22] border border-[#612d38] text-[#f0a8b4]'
                  : 'bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white'
              }`}
            >
              <Heart size={14} fill={isFavorite ? 'currentColor' : 'none'} />
              <span>{isFavorite ? 'محفوظ في المفضلة' : 'حفظ في المفضلة'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
