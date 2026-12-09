import React from 'react';
import { BookOpen, Copy, Heart } from 'lucide-react';
import type { Post } from '../types';

interface PostCardProps {
  post: Post;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onOpen: (post: Post) => void;
  onCopy: (post: Post) => void;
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

  const isLong = post.body.length > 170;

  return (
    <article className="rounded-[18px] border border-[#202c26] bg-gradient-to-b from-[#131b17] to-[#0d1210] p-4 transition-colors hover:border-[#2c4036]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-[#55c69a] min-w-0">
          <span className="font-medium truncate">{post.category}</span>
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
          aria-label={isFavorite ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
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
        className="w-full text-right block mt-2 focus:outline-none"
      >
        <h3 className="text-[15px] font-bold text-[#f1f2ec] leading-snug mb-2">
          {post.title}
        </h3>
        <p className="font-amiri text-[19px] leading-[1.9] text-[#d5ded6] line-clamp-4">
          {post.body}
        </p>
      </button>

      <div className="flex items-center justify-between gap-2 border-t border-white/[0.06] mt-3.5 pt-2.5">
        <span className="text-[10px] text-[#839188] tabular-nums">{formattedDate}</span>

        <div className="flex items-center gap-1">
          {isLong && (
            <button
              type="button"
              onClick={() => onOpen(post)}
              className="min-h-[38px] px-2.5 rounded-[10px] text-[11px] text-[#c9ad72] hover:bg-[#1e1b13] flex items-center gap-1 whitespace-nowrap"
            >
              <BookOpen size={13} />
              <span>قراءة كاملة</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onCopy(post)}
            className="min-h-[38px] px-2.5 rounded-[10px] text-[11px] text-[#93a098] hover:text-[#f1f2ec] hover:bg-[#17211c] flex items-center gap-1 whitespace-nowrap"
          >
            <Copy size={13} />
            <span>نسخ</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(post.id)}
            className={`min-h-[38px] px-2.5 rounded-[10px] text-[11px] flex items-center gap-1 whitespace-nowrap ${
              isFavorite
                ? 'text-[#e28596] bg-[#2a171c]'
                : 'text-[#55c69a] hover:bg-[#162b21]'
            }`}
          >
            <Heart size={13} fill={isFavorite ? 'currentColor' : 'none'} />
            <span>{isFavorite ? 'في المفضلة' : 'مفضلة'}</span>
          </button>
        </div>
      </div>
    </article>
  );
};
