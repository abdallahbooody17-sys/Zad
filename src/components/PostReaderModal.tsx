import React, { useState } from 'react';
import { Copy, Heart, Minus, Plus, X } from 'lucide-react';
import type { Post } from '../types';

interface PostReaderModalProps {
  post: Post | null;
  isFavorite: boolean;
  onClose: () => void;
  onToggleFavorite: (id: string) => void;
  onCopy: (post: Post) => void;
}

export const PostReaderModal: React.FC<PostReaderModalProps> = ({
  post,
  isFavorite,
  onClose,
  onToggleFavorite,
  onCopy,
}) => {
  const [fontSize, setFontSize] = useState(21);

  if (!post) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={post.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[480px] max-h-[86dvh] rounded-t-[28px] bg-gradient-to-b from-[#131c18] to-[#0b0f0d] border-t border-x border-[#26352d] p-5 pb-7 flex flex-col shadow-[0_-20px_60px_rgba(0,0,0,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-10 h-1 rounded-full bg-[#324239] mx-auto mb-4 shrink-0" />

        <div className="flex items-start justify-between gap-3 mb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-[#55c69a] mb-1">
              <span>{post.category}</span>
              {post.reference && (
                <>
                  <span aria-hidden="true" className="text-[#56665d]">
                    ·
                  </span>
                  <span className="text-[#c9ad72]">{post.reference}</span>
                </>
              )}
            </div>
            <h2 className="text-[18px] font-bold text-[#f1f2ec] leading-snug">
              {post.title}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[44px] min-h-[44px] rounded-[12px] border border-[#233029] bg-[#0f1613] text-[#9eb0a5] grid place-items-center shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center justify-between py-2 px-3 rounded-[12px] bg-[#090e0c] border border-[#1d2822] mb-4 shrink-0">
          <span className="text-[11px] text-[#93a098]">حجم الخط</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.max(17, s - 2))}
              aria-label="تصغير الخط"
              className="min-w-[38px] min-h-[38px] rounded-[9px] bg-[#141d19] border border-[#24332b] text-[#d5ded6] grid place-items-center"
            >
              <Minus size={14} />
            </button>
            <span className="text-[11px] text-[#c9ad72] w-8 text-center tabular-nums">
              {fontSize}
            </span>
            <button
              type="button"
              onClick={() => setFontSize((s) => Math.min(30, s + 2))}
              aria-label="تكبير الخط"
              className="min-w-[38px] min-h-[38px] rounded-[9px] bg-[#141d19] border border-[#24332b] text-[#d5ded6] grid place-items-center"
            >
              <Plus size={14} />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto flex-1 pl-1">
          <p
            className="font-amiri text-[#eef3ee] leading-[2.05] whitespace-pre-line"
            style={{ fontSize: `${fontSize}px` }}
          >
            {post.body}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5 mt-5 pt-4 border-t border-[#1e2a23] shrink-0">
          <button
            type="button"
            onClick={() => onCopy(post)}
            className="min-h-[46px] rounded-[13px] border border-[#26352d] bg-[#121a16] text-[#d9e3dc] text-[12px] font-semibold flex items-center justify-center gap-2"
          >
            <Copy size={15} />
            <span>نسخ النص</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleFavorite(post.id)}
            className={`min-h-[46px] rounded-[13px] text-[12px] font-semibold flex items-center justify-center gap-2 ${
              isFavorite
                ? 'bg-[#361b22] border border-[#612d38] text-[#f0a8b4]'
                : 'bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white'
            }`}
          >
            <Heart size={15} fill={isFavorite ? 'currentColor' : 'none'} />
            <span>{isFavorite ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
