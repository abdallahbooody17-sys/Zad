import React from 'react';
import { ChevronLeft, Copy, Heart } from 'lucide-react';
import type { Post } from '../types';
import { getStoryPlainPreview, splitPostIntoPages } from '../utils/storyPages';

interface PostCardProps {
  post: Post;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpen: (post: Post) => void;
  onCopy: (post: Post) => void;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  isFavorite,
  onToggleFavorite,
  onOpen,
  onCopy,
}) => {
  const formattedDate = new Date(post.created_at).toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  const pages = splitPostIntoPages(post.body);
  const pageCount = pages.length;
  const plainPreview = getStoryPlainPreview(post.body);

  return (
    <article className="rounded-[18px] border border-[#202c26] bg-gradient-to-b from-[#131b17] to-[#0d1210] p-4 transition-colors hover:border-[#2c4036]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-[#55c69a] min-w-0">
          <span className="font-semibold truncate">{post.category}</span>
          {pageCount > 1 && (
            <>
              <span aria-hidden="true" className="text-[#56665d]">
                ·
              </span>
              <span className="text-[#f0d89d] font-bold shrink-0">
                {toArDigits(pageCount)} صفحة
              </span>
            </>
          )}
          {post.reference && (
            <>
              <span aria-hidden="true" className="text-[#56665d]">
                ·
              </span>
              <span className="text-[#93a098] truncate">{post.reference}</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleFavorite(post.id)}
          aria-label={isFavorite ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
          className={`min-w-[44px] min-h-[44px] -my-2 -ml-2 rounded-[12px] grid place-items-center transition-colors ${
            isFavorite ? 'text-[#e28596]' : 'text-[#7f8e84] hover:text-[#c7d3cb]'
          }`}
        >
          <Heart size={18} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
      </div>

      <button
        type="button"
        onClick={() => onOpen(post)}
        className="w-full text-right block mt-1.5 focus:outline-none"
      >
        <h3 className="text-[15px] font-bold text-[#f1f2ec] leading-snug mb-1.5">
          {post.title}
        </h3>
        <p className="font-amiri text-[19px] leading-[1.9] text-[#d5ded6] line-clamp-3">
          {plainPreview}
        </p>
      </button>

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] mt-3 pt-2.5">
        <span className="text-[10px] text-[#839188] tabular-nums">{formattedDate}</span>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onCopy(post)}
            className="min-h-[34px] px-2 text-[11px] text-[#9eb0a5] hover:text-[#f1f2ec] flex items-center gap-1 whitespace-nowrap"
          >
            <Copy size={13} />
            <span>نسخ</span>
          </button>

          <button
            type="button"
            onClick={() => onOpen(post)}
            className="min-h-[34px] px-2 text-[11px] font-bold text-[#f0d89d] hover:text-[#f7e7bf] flex items-center gap-0.5 whitespace-nowrap"
          >
            <span>{pageCount > 1 ? 'اقرأ الآن' : 'فتح'}</span>
            <ChevronLeft size={14} />
          </button>
        </div>
      </div>
    </article>
  );
};
