import React, { useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  LoaderCircle,
  Pencil,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { CATEGORIES, CONTENT_CATEGORIES } from '../data/initialContent';
import type { ContentCategory, Notice, Post } from '../types';

interface AdminDashboardProps {
  posts: Post[];
  notices: Notice[];
  hasDatabasePosts: boolean;
  isDemoMode: boolean;
  onSavePost: (
    payload: {
      title: string;
      body: string;
      category: ContentCategory;
      reference: string;
      is_published: boolean;
    },
    editingId: string | null
  ) => Promise<boolean>;
  onTogglePublish: (post: Post) => Promise<void>;
  onDeletePost: (id: string) => Promise<void>;
  onSeedInitialPosts: () => Promise<void>;
  onPublishNotice: (title: string, body: string) => Promise<boolean>;
  onDeleteNotice: (id: string) => Promise<void>;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  posts,
  notices,
  hasDatabasePosts,
  isDemoMode,
  onSavePost,
  onTogglePublish,
  onDeletePost,
  onSeedInitialPosts,
  onPublishNotice,
  onDeleteNotice,
}) => {
  const [adminTab, setAdminTab] = useState<'posts' | 'notices'>('posts');
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postCategory, setPostCategory] = useState<ContentCategory>('أدعية');
  const [postReference, setPostReference] = useState('');
  const [postPublished, setPostPublished] = useState(true);
  const [filterCategory, setFilterCategory] = useState<string>('الكل');
  const [savingPost, setSavingPost] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [sendingNotice, setSendingNotice] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'post' | 'notice';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const publishedCount = useMemo(
    () => posts.filter((p) => p.is_published !== false).length,
    [posts]
  );
  const draftCount = posts.length - publishedCount;

  const filteredPosts = useMemo(
    () =>
      posts.filter(
        (p) => filterCategory === 'الكل' || p.category === filterCategory
      ),
    [posts, filterCategory]
  );

  function openNewEditor() {
    setEditingId(null);
    setPostTitle('');
    setPostBody('');
    setPostCategory('أدعية');
    setPostReference('');
    setPostPublished(true);
    setShowEditor(true);
  }

  function openEditEditor(post: Post) {
    setEditingId(post.id);
    setPostTitle(post.title);
    setPostBody(post.body);
    setPostCategory(
      (CONTENT_CATEGORIES.includes(post.category as ContentCategory)
        ? post.category
        : 'أدعية') as ContentCategory
    );
    setPostReference(post.reference ?? '');
    setPostPublished(post.is_published !== false);
    setShowEditor(true);
  }

  async function handleSubmitPost(e: React.FormEvent) {
    e.preventDefault();
    if (!postTitle.trim() || !postBody.trim()) return;
    setSavingPost(true);
    const ok = await onSavePost(
      {
        title: postTitle.trim(),
        body: postBody.trim(),
        category: postCategory,
        reference: postReference.trim(),
        is_published: postPublished,
      },
      editingId
    );
    setSavingPost(false);
    if (ok) {
      setShowEditor(false);
      setEditingId(null);
      setPostTitle('');
      setPostBody('');
      setPostReference('');
    }
  }

  async function handleSubmitNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) return;
    setSendingNotice(true);
    const ok = await onPublishNotice(noticeTitle.trim(), noticeBody.trim());
    setSendingNotice(false);
    if (ok) {
      setNoticeTitle('');
      setNoticeBody('');
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    if (confirmDelete.type === 'post') {
      await onDeletePost(confirmDelete.id);
    } else {
      await onDeleteNotice(confirmDelete.id);
    }
    setDeleting(false);
    setConfirmDelete(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 p-4 rounded-[16px] border border-[#4c432d] bg-[#1b1811] text-[#e0c892]">
        <div className="w-10 h-10 rounded-[12px] bg-[#2a2315] border border-[#594b2d] grid place-items-center shrink-0">
          <ShieldCheck size={20} className="text-[#c9ad72]" />
        </div>
        <div className="min-w-0">
          <b className="block text-[13px] font-bold">لوحة إدارة زاد المسلم</b>
          <small className="block text-[11px] text-[#b8aa86] mt-0.5">
            {isDemoMode
              ? 'معاينة محلية للوحة الإدارة.'
              : 'تم التحقق من صلاحية الإدارة عبر الخادم بنجاح.'}
          </small>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {publishedCount}
          </span>
          <small className="text-[10px] text-[#55c69a]">منشور منشور</small>
        </div>
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {draftCount}
          </span>
          <small className="text-[10px] text-[#c9ad72]">مسودة</small>
        </div>
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {notices.length}
          </span>
          <small className="text-[10px] text-[#93a098]">إشعار مرسل</small>
        </div>
      </div>

      <div className="grid grid-cols-2 p-1 rounded-[14px] bg-[#0a0f0d] border border-[#202c26]">
        <button
          type="button"
          onClick={() => setAdminTab('posts')}
          className={`min-h-[44px] rounded-[10px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'posts'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <span>إدارة المحتوى</span>
        </button>
        <button
          type="button"
          onClick={() => setAdminTab('notices')}
          className={`min-h-[44px] rounded-[10px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'notices'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <Bell size={14} />
          <span>الإشعارات العامة</span>
        </button>
      </div>

      {adminTab === 'posts' ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={openNewEditor}
              className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.28)]"
            >
              <Plus size={18} />
              <span>إضافة دعاء أو ذكر أو محتوى جديد</span>
            </button>

            {!hasDatabasePosts && !isDemoMode && (
              <button
                type="button"
                disabled={seeding}
                onClick={async () => {
                  setSeeding(true);
                  await onSeedInitialPosts();
                  setSeeding(false);
                }}
                className="w-full min-h-[44px] rounded-[12px] border border-[#325e49] bg-[#11231b] text-[#9be0bc] text-[12px] font-semibold flex items-center justify-center gap-2"
              >
                {seeding ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Database size={15} />
                )}
                <span>حفظ المحتوى المبدئي في قاعدة البيانات</span>
              </button>
            )}
          </div>

          {showEditor && (
            <form
              onSubmit={handleSubmitPost}
              className="rounded-[18px] border border-[#283830] bg-[#101613] p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                  {editingId ? 'تعديل المنشور' : 'إنشاء منشور جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="text-[11px] text-[#93a098] hover:text-[#f1f2ec] px-2 py-1"
                >
                  إغلاق
                </button>
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1.5">عنوان المنشور</span>
                <input
                  required
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="مثال: أذكار الصباح أو قصة نبي الله موسى"
                  className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">القسم</span>
                  <select
                    value={postCategory}
                    onChange={(e) =>
                      setPostCategory(e.target.value as ContentCategory)
                    }
                    className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                  >
                    {CONTENT_CATEGORIES.map((c) => (
                      <option key={c} value={c} className="bg-[#101613]">
                        {c}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">المصدر / المرجع</span>
                  <input
                    value={postReference}
                    onChange={(e) => setPostReference(e.target.value)}
                    placeholder="مثال: صحيح مسلم"
                    className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                  />
                </label>
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1.5">المحتوى</span>
                <textarea
                  required
                  rows={5}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder="اكتب الدعاء أو الذكر أو الآية أو الحديث أو القصة هنا..."
                  className="w-full bg-[#080d0b] border border-[#26342c] rounded-[12px] p-3 text-[13px] leading-[1.85] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <label className="flex items-center justify-between py-2.5 px-3 rounded-[12px] bg-[#0a0f0d] border border-[#1f2b24] cursor-pointer">
                <span className="text-[12px] text-[#d5ded6]">
                  نشر مباشر للأعضاء
                </span>
                <input
                  type="checkbox"
                  checked={postPublished}
                  onChange={(e) => setPostPublished(e.target.checked)}
                  className="w-4 h-4 accent-[#3ca77a]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingPost}
                  className="min-h-[46px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                >
                  {savingPost ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={15} />
                  )}
                  <span>{postPublished ? 'حفظ ونشر' : 'حفظ كمسودة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="min-h-[46px] rounded-[12px] border border-[#24322b] bg-[#141c18] text-[#b9c6bd] text-[12px] font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setFilterCategory(c)}
                className={`min-h-[38px] px-3 rounded-full text-[11px] whitespace-nowrap border transition-colors ${
                  filterCategory === c
                    ? 'bg-[#1b3c2d] border-[#32664b] text-[#a5e1bd]'
                    : 'bg-[#101613] border-[#202c26] text-[#93a098]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] divide-y divide-[#1c2621]">
            {filteredPosts.map((post) => (
              <div
                key={post.id}
                className="flex items-center justify-between gap-2 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] mb-1">
                    <span className="text-[#55c69a]">{post.category}</span>
                    <span className="text-[#55645c]">·</span>
                    <span
                      className={
                        post.is_published !== false
                          ? 'text-[#93a098]'
                          : 'text-[#c9ad72]'
                      }
                    >
                      {post.is_published !== false ? 'منشور' : 'مسودة'}
                    </span>
                    {post.isSample && (
                      <>
                        <span className="text-[#55645c]">·</span>
                        <span className="text-[#c9ad72]">محتوى مبدئي</span>
                      </>
                    )}
                  </div>
                  <b className="block text-[12px] font-semibold text-[#f1f2ec] truncate">
                    {post.title}
                  </b>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!post.isSample && (
                    <>
                      <button
                        type="button"
                        onClick={() => onTogglePublish(post)}
                        title={
                          post.is_published !== false
                            ? 'تحويل إلى مسودة'
                            : 'نشر المنشور'
                        }
                        aria-label={
                          post.is_published !== false
                            ? 'إلغاء النشر'
                            : 'نشر المنشور'
                        }
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#223029] bg-[#131b17] text-[#c9ad72] grid place-items-center"
                      >
                        {post.is_published !== false ? (
                          <Eye size={15} />
                        ) : (
                          <EyeOff size={15} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditEditor(post)}
                        aria-label="تعديل المنشور"
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#223029] bg-[#131b17] text-[#a5e1bd] grid place-items-center"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            type: 'post',
                            id: post.id,
                            label: post.title,
                          })
                        }
                        aria-label="حذف المنشور"
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#3a2225] bg-[#1d1214] text-[#e07a7a] grid place-items-center"
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}

            {filteredPosts.length === 0 && (
              <div className="p-8 text-center text-[12px] text-[#839188]">
                لا توجد منشورات في هذا القسم بعد.
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <form
            onSubmit={handleSubmitNotice}
            className="rounded-[18px] border border-[#202c26] bg-[#101613] p-4 space-y-3.5"
          >
            <h3 className="text-[14px] font-bold text-[#f1f2ec] flex items-center gap-2">
              <Send size={16} className="text-[#55c69a]" />
              <span>إرسال إشعار جديد للأعضاء</span>
            </h3>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">عنوان الإشعار</span>
              <input
                required
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                placeholder="مثال: تذكير بصلاة الضحى أو أذكار المساء"
                className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">نص الإشعار</span>
              <textarea
                required
                rows={3}
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                placeholder="اكتب نص التنبيه الذي سيظهر لجميع الأعضاء..."
                className="w-full bg-[#080d0b] border border-[#26342c] rounded-[12px] p-3 text-[12px] leading-[1.8] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <button
              type="submit"
              disabled={sendingNotice}
              className="w-full min-h-[46px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-2"
            >
              {sendingNotice ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Send size={15} />
              )}
              <span>نشر الإشعار لجميع الأعضاء</span>
            </button>
          </form>

          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] divide-y divide-[#1c2621]">
            {notices.map((notice) => (
              <div
                key={notice.id}
                className="flex items-start justify-between gap-3 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <b className="block text-[12px] text-[#f1f2ec]">
                    {notice.title}
                  </b>
                  <p className="text-[11px] text-[#9eb0a5] leading-[1.7] mt-1">
                    {notice.body}
                  </p>
                  <small className="block text-[10px] text-[#6d7c73] mt-1">
                    {new Date(notice.created_at).toLocaleDateString('ar-EG')}
                  </small>
                </div>

                {!notice.isSample && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({
                        type: 'notice',
                        id: notice.id,
                        label: notice.title,
                      })
                    }
                    aria-label="حذف الإشعار"
                    className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#3a2225] bg-[#1d1214] text-[#e07a7a] grid place-items-center shrink-0"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}

            {notices.length === 0 && (
              <div className="p-8 text-center text-[12px] text-[#839188]">
                لم يتم إرسال أي إشعارات بعد.
              </div>
            )}
          </div>
        </div>
      )}

      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm"
        >
          <div className="w-full max-w-[360px] rounded-[22px] border border-[#3b2729] bg-[#141716] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
            <h4 className="text-[15px] font-bold text-[#f1f2ec]">
              تأكيد الحذف
            </h4>
            <p className="text-[12px] text-[#b8c4bc] leading-[1.75]">
              هل أنت متأكد من حذف «{confirmDelete.label}»؟ لا يمكن التراجع عن
              هذه الخطوة.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="min-h-[44px] rounded-[12px] bg-[#9c3238] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
              >
                {deleting && <LoaderCircle size={14} className="animate-spin" />}
                <span>نعم، احذف</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[44px] rounded-[12px] border border-[#26352d] bg-[#141c18] text-[#cbd6cf] text-[12px] font-semibold"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
