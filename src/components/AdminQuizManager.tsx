import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  FileJson,
  HelpCircle,
  LoaderCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  QUIZ_CATEGORIES,
  type AdminQuizAnalytics,
  type AdminQuizQuestion,
  type QuizCategory,
  type QuizDifficulty,
} from '../types';
import { CustomSelectSheet } from './CustomSelectSheet';

interface AdminQuizManagerProps {
  getAdminHeaders: () => Promise<Record<string, string>>;
  onNotifyToast: (msg: string) => void;
}

const DIFFICULTIES: QuizDifficulty[] = ['سهل', 'متوسط', 'متقدم'];

export const AdminQuizManager: React.FC<AdminQuizManagerProps> = ({
  getAdminHeaders,
  onNotifyToast,
}) => {
  const [subView, setSubView] = useState<'questions' | 'analytics'>('questions');
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<AdminQuizQuestion[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [stats, setStats] = useState<{
    totalQuestions: number;
    activeCount: number;
    disabledCount: number;
    byCategory: Record<string, { total: number; active: number }>;
  } | null>(null);

  const [filterCategory, setFilterCategory] = useState<string>('الكل');
  const [filterDifficulty, setFilterDifficulty] = useState<string>('الكل');
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'disabled'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Editor state
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [qCategory, setQCategory] = useState<QuizCategory>(QUIZ_CATEGORIES[0]);
  const [qDifficulty, setQDifficulty] = useState<QuizDifficulty>('متوسط');
  const [qPrompt, setQPrompt] = useState('');
  const [qOpt0, setQOpt0] = useState('');
  const [qOpt1, setQOpt1] = useState('');
  const [qOpt2, setQOpt2] = useState('');
  const [qOpt3, setQOpt3] = useState('');
  const [qCorrectIdx, setQCorrectIdx] = useState<0 | 1 | 2 | 3>(0);
  const [qExplanation, setQExplanation] = useState('');
  const [qWrongNote, setQWrongNote] = useState('');
  const [qReference, setQReference] = useState('');
  const [qActive, setQActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Bulk JSON import state
  const [showImport, setShowImport] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [importing, setImporting] = useState(false);

  // Analytics state
  const [analytics, setAnalytics] = useState<AdminQuizAnalytics | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  const loadQuestions = useCallback(
    async (targetPage = page) => {
      setLoading(true);
      try {
        const headers = await getAdminHeaders();
        const params = new URLSearchParams();
        params.set('page', String(targetPage));
        params.set('limit', '15');
        if (filterCategory !== 'الكل') params.set('category', filterCategory);
        if (filterDifficulty !== 'الكل') params.set('difficulty', filterDifficulty);
        if (filterStatus !== 'all') params.set('status', filterStatus);
        if (searchQuery.trim()) params.set('search', searchQuery.trim());

        const res = await fetch(`/api/admin/quiz/questions?${params.toString()}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          headers,
        });
        const data = (await res.json().catch(() => ({}))) as {
          questions?: AdminQuizQuestion[];
          total?: number;
          page?: number;
          totalPages?: number;
          stats?: typeof stats;
          error?: string;
        };
        if (!res.ok) {
          onNotifyToast(data.error || 'تعذر تحميل بنك الأسئلة.');
          return;
        }
        setQuestions(data.questions || []);
        setTotal(data.total ?? 0);
        setPage(data.page ?? 1);
        setTotalPages(data.totalPages ?? 1);
        if (data.stats) setStats(data.stats);
      } catch {
        onNotifyToast('تعذر الاتصال بالخادم لتحميل الأسئلة.');
      } finally {
        setLoading(false);
      }
    },
    [
      page,
      filterCategory,
      filterDifficulty,
      filterStatus,
      searchQuery,
      getAdminHeaders,
      onNotifyToast,
    ]
  );

  const loadAnalytics = useCallback(async () => {
    setLoadingAnalytics(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/quiz/analytics', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as AdminQuizAnalytics;
        setAnalytics(data);
      }
    } catch {
      // Non-fatal
    } finally {
      setLoadingAnalytics(false);
    }
  }, [getAdminHeaders]);

  useEffect(() => {
    void loadQuestions(page);
  }, [page, filterCategory, filterDifficulty, filterStatus, loadQuestions]);

  useEffect(() => {
    if (subView === 'analytics') {
      void loadAnalytics();
    }
  }, [subView, loadAnalytics]);

  function openNewForm() {
    setEditingId(null);
    setQCategory(QUIZ_CATEGORIES[0]);
    setQDifficulty('متوسط');
    setQPrompt('');
    setQOpt0('');
    setQOpt1('');
    setQOpt2('');
    setQOpt3('');
    setQCorrectIdx(0);
    setQExplanation('');
    setQWrongNote('');
    setQReference('');
    setQActive(true);
    setShowImport(false);
    setShowEditor(true);
  }

  function openEditForm(item: AdminQuizQuestion) {
    setEditingId(item.id);
    setQCategory(item.category);
    setQDifficulty(item.difficulty);
    setQPrompt(item.question);
    setQOpt0(item.options[0] || '');
    setQOpt1(item.options[1] || '');
    setQOpt2(item.options[2] || '');
    setQOpt3(item.options[3] || '');
    setQCorrectIdx(item.correct_index);
    setQExplanation(item.explanation);
    setQWrongNote(item.wrong_options_note || '');
    setQReference(item.reference);
    setQActive(item.is_active);
    setShowImport(false);
    setShowEditor(true);
  }

  async function handleSaveQuestion(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const headers = await getAdminHeaders();
      const payload = {
        category: qCategory,
        difficulty: qDifficulty,
        question: qPrompt.trim(),
        options: [qOpt0.trim(), qOpt1.trim(), qOpt2.trim(), qOpt3.trim()],
        correctIndex: qCorrectIdx,
        explanation: qExplanation.trim(),
        wrongOptionsNote: qWrongNote.trim(),
        reference: qReference.trim(),
        is_active: qActive,
      };
      const url = editingId
        ? `/api/admin/quiz/questions/${encodeURIComponent(editingId)}`
        : '/api/admin/quiz/questions';
      const res = await fetch(url, {
        method: editingId ? 'PUT' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر حفظ السؤال.');
        return;
      }
      onNotifyToast(editingId ? 'تم تعديل السؤال بنجاح.' : 'تمت إضافة السؤال إلى البنك بنجاح.');
      setShowEditor(false);
      await loadQuestions(editingId ? page : 1);
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم لحفظ السؤال.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: AdminQuizQuestion) {
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(
        `/api/admin/quiz/questions/${encodeURIComponent(item.id)}/toggle`,
        {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ is_active: !item.is_active }),
        }
      );
      if (!res.ok) {
        onNotifyToast('تعذر تغيير حالة السؤال.');
        return;
      }
      onNotifyToast(!item.is_active ? 'تم تفعيل السؤال.' : 'تم تعطيل السؤال.');
      await loadQuestions(page);
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم.');
    }
  }

  async function handleDeleteQuestion(item: AdminQuizQuestion) {
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(
        `/api/admin/quiz/questions/${encodeURIComponent(item.id)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
          headers,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر حذف السؤال.');
        return;
      }
      onNotifyToast(data.message || 'تم تنفيذ الإجراء بنجاح.');
      await loadQuestions(page);
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم.');
    }
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    let parsed: unknown;
    try {
      parsed = JSON.parse(importJson);
    } catch {
      onNotifyToast('صيغة JSON غير صالحة. يرجى مراجعة الأقواس والفواصل.');
      return;
    }
    const items = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;
    if (!items) {
      onNotifyToast('يجب أن يكون الإدخال مصفوفة JSON من الأسئلة.');
      return;
    }

    setImporting(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/quiz/import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        insertedCount?: number;
        skippedDuplicates?: number;
        invalidCount?: number;
        errors?: string[];
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر استيراد الأسئلة.');
        return;
      }
      onNotifyToast(
        `تم استيراد ${data.insertedCount ?? 0} سؤال (تخطي مكرر: ${
          data.skippedDuplicates ?? 0
        }، غير صالح: ${data.invalidCount ?? 0}).`
      );
      setImportJson('');
      setShowImport(false);
      await loadQuestions(1);
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم أثناء الاستيراد.');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* ملخص سريع */}
      <div className="grid grid-cols-3 gap-2">
        <div className="rounded-[14px] border border-[#223029] bg-[#101613] p-3 text-center">
          <b className="block text-[18px] font-extrabold text-[#f1f2ec] tabular-nums">
            {stats?.totalQuestions ?? 1000}
          </b>
          <small className="text-[10px] text-[#55c69a]">إجمالي الأسئلة</small>
        </div>
        <div className="rounded-[14px] border border-[#223029] bg-[#101613] p-3 text-center">
          <b className="block text-[18px] font-extrabold text-[#a7e6c4] tabular-nums">
            {stats?.activeCount ?? 1000}
          </b>
          <small className="text-[10px] text-[#9eb0a5]">مفعل</small>
        </div>
        <div className="rounded-[14px] border border-[#223029] bg-[#101613] p-3 text-center">
          <b className="block text-[18px] font-extrabold text-[#c9ad72] tabular-nums">
            {stats?.disabledCount ?? 0}
          </b>
          <small className="text-[10px] text-[#9eb0a5]">معطّل</small>
        </div>
      </div>

      {/* التبويب الفرعي: إدارة الأسئلة / الإحصائيات */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[14px] bg-[#0a0f0d] border border-[#202c26]">
        <button
          type="button"
          onClick={() => setSubView('questions')}
          className={`min-h-[40px] rounded-[10px] text-[12px] font-bold flex items-center justify-center gap-1.5 ${
            subView === 'questions'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098]'
          }`}
        >
          <HelpCircle size={14} />
          <span>بنك الأسئلة</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('analytics')}
          className={`min-h-[40px] rounded-[10px] text-[12px] font-bold flex items-center justify-center gap-1.5 ${
            subView === 'analytics'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098]'
          }`}
        >
          <BarChart3 size={14} />
          <span>إحصائيات المشاركين</span>
        </button>
      </div>

      {subView === 'analytics' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-bold text-[#f1f2ec]">
              أداء قسم «اختبر دينك»
            </h3>
            <button
              type="button"
              onClick={() => void loadAnalytics()}
              className="min-h-[34px] px-3 rounded-[9px] border border-[#26352d] bg-[#111915] text-[#9be0bc] text-[11px] flex items-center gap-1.5"
            >
              <RefreshCw size={13} className={loadingAnalytics ? 'animate-spin' : ''} />
              <span>تحديث</span>
            </button>
          </div>

          {loadingAnalytics && !analytics ? (
            <div className="rounded-[18px] border border-[#202c26] bg-[#101513] p-8 text-center">
              <LoaderCircle size={20} className="animate-spin text-[#55c69a] mx-auto" />
            </div>
          ) : analytics ? (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[15px] border border-[#223029] bg-[#101613] p-3.5">
                  <b className="block text-[18px] font-extrabold text-[#f1f2ec] tabular-nums">
                    {analytics.totalParticipants}
                  </b>
                  <small className="text-[11px] text-[#9eb0a5]">إجمالي المشاركين</small>
                </div>
                <div className="rounded-[15px] border border-[#223029] bg-[#101613] p-3.5">
                  <b className="block text-[18px] font-extrabold text-[#55c69a] tabular-nums">
                    {analytics.totalAnswersEver} ({analytics.accuracyPercent}%)
                  </b>
                  <small className="text-[11px] text-[#9eb0a5]">إجمالي الإجابات والدقة</small>
                </div>
                <div className="rounded-[15px] border border-[#223029] bg-[#101613] p-3.5">
                  <b className="block text-[18px] font-extrabold text-[#f0d89d] tabular-nums">
                    {analytics.todayCompletions} / {analytics.todayActiveUsers}
                  </b>
                  <small className="text-[11px] text-[#9eb0a5]">أتمّوا ٢٥ سؤال اليوم</small>
                </div>
                <div className="rounded-[15px] border border-[#223029] bg-[#101613] p-3.5">
                  <b className="block text-[18px] font-extrabold text-[#c9ad72] tabular-nums">
                    {analytics.goal5000Achievers}
                  </b>
                  <small className="text-[11px] text-[#9eb0a5]">بلغوا هدف ٥٠٠٠ نقطة</small>
                </div>
              </div>

              <div className="rounded-[18px] border border-[#202c26] bg-[#101513] p-4 space-y-2.5">
                <h4 className="text-[13px] font-bold text-[#f1f2ec]">
                  توزيع البنك حسب الأقسام العشرة
                </h4>
                <div className="divide-y divide-[#1a231e]">
                  {QUIZ_CATEGORIES.map((cat) => {
                    const row = analytics.byCategory[cat] || { total: 0, active: 0 };
                    return (
                      <div
                        key={cat}
                        className="py-2 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="text-[#dce5df]">{cat}</span>
                        <span className="text-[#55c69a] font-bold tabular-nums shrink-0">
                          {row.active} مفعل / {row.total}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {analytics.recentParticipants.length > 0 && (
                <div className="rounded-[18px] border border-[#202c26] bg-[#101513] overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#1c2621] flex items-center gap-2">
                    <Users size={15} className="text-[#c9ad72]" />
                    <h4 className="text-[13px] font-bold text-[#f1f2ec]">
                      نشاط الأعضاء اليوم
                    </h4>
                  </div>
                  <div className="divide-y divide-[#1a231e]">
                    {analytics.recentParticipants.map((p) => (
                      <div
                        key={p.userId}
                        className="px-4 py-2.5 flex items-center justify-between gap-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <b className="block text-[#f1f2ec] truncate">{p.displayName}</b>
                          <small className="text-[#8e9f95]">
                            اليوم: {p.answeredToday}/25 (صحيح: {p.correctToday})
                          </small>
                        </div>
                        <span className="text-[#f0d89d] font-bold tabular-nums shrink-0">
                          {p.totalPoints} نقطة
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* أزرار إضافة واستيراد */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={openNewForm}
              className="min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
            >
              <Plus size={16} />
              <span>إضافة سؤال جديد</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setShowEditor(false);
                setShowImport((v) => !v);
              }}
              className="min-h-[44px] rounded-[12px] border border-[#4a3e23] bg-[#19160e] text-[#f0d89d] text-[12px] font-bold flex items-center justify-center gap-1.5"
            >
              <FileJson size={16} />
              <span>استيراد JSON</span>
            </button>
          </div>

          {/* نموذج إضافة / تعديل سؤال */}
          {showEditor && (
            <form
              onSubmit={handleSaveQuestion}
              className="rounded-[18px] border border-[#2a3f34] bg-[#101613] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                  {editingId ? 'تعديل السؤال' : 'إضافة سؤال ديني جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="text-[11px] text-[#93a098]"
                >
                  إغلاق
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1">القسم</span>
                  <CustomSelectSheet
                    ariaLabel="القسم"
                    value={qCategory}
                    options={QUIZ_CATEGORIES.map((c) => ({ value: c, label: c }))}
                    onChange={(val) => setQCategory(val as QuizCategory)}
                    title="اختيار القسم"
                    searchable={false}
                    triggerClassName="w-full min-h-[40px] bg-[#080d0b] border border-[#26342c] rounded-[10px] px-2.5 text-[11px] text-[#f1f2ec]"
                  />
                </div>
                <div className="text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1">الصعوبة</span>
                  <CustomSelectSheet
                    ariaLabel="الصعوبة"
                    value={qDifficulty}
                    options={DIFFICULTIES.map((d) => ({ value: d, label: d }))}
                    onChange={(val) => setQDifficulty(val as QuizDifficulty)}
                    title="مستوى الصعوبة"
                    searchable={false}
                    triggerClassName="w-full min-h-[40px] bg-[#080d0b] border border-[#26342c] rounded-[10px] px-2.5 text-[11px] text-[#f1f2ec]"
                  />
                </div>
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1">نص السؤال</span>
                <textarea
                  required
                  rows={2}
                  value={qPrompt}
                  onChange={(e) => setQPrompt(e.target.value)}
                  className="w-full bg-[#080d0b] border border-[#26342c] rounded-[10px] p-2.5 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <div className="space-y-2">
                <span className="block text-[11px] text-[#c9d1cb]">
                  الاختيارات الأربعة (حدد الدائرة بجانب الإجابة الصحيحة):
                </span>
                {[
                  { val: qOpt0, set: setQOpt0, label: 'الاختيار أ', idx: 0 as const },
                  { val: qOpt1, set: setQOpt1, label: 'الاختيار ب', idx: 1 as const },
                  { val: qOpt2, set: setQOpt2, label: 'الاختيار ج', idx: 2 as const },
                  { val: qOpt3, set: setQOpt3, label: 'الاختيار د', idx: 3 as const },
                ].map((opt) => (
                  <div key={opt.idx} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="correctIndex"
                      checked={qCorrectIdx === opt.idx}
                      onChange={() => setQCorrectIdx(opt.idx)}
                      className="w-4 h-4 accent-[#3ca77a] shrink-0"
                    />
                    <input
                      required
                      value={opt.val}
                      onChange={(e) => opt.set(e.target.value)}
                      placeholder={opt.label}
                      className="flex-1 min-h-[38px] bg-[#080d0b] border border-[#26342c] rounded-[10px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                    />
                  </div>
                ))}
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1">تفسير الإجابة الصحيحة</span>
                <textarea
                  required
                  rows={2}
                  value={qExplanation}
                  onChange={(e) => setQExplanation(e.target.value)}
                  className="w-full bg-[#080d0b] border border-[#26342c] rounded-[10px] p-2.5 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1">توضيح الاختيارات الأخرى (اختياري)</span>
                <input
                  value={qWrongNote}
                  onChange={(e) => setQWrongNote(e.target.value)}
                  className="w-full min-h-[38px] bg-[#080d0b] border border-[#26342c] rounded-[10px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1">المرجع الموثوق</span>
                <input
                  required
                  value={qReference}
                  onChange={(e) => setQReference(e.target.value)}
                  placeholder="مثال: سورة البقرة: 255 أو صحيح البخاري"
                  className="w-full min-h-[38px] bg-[#080d0b] border border-[#26342c] rounded-[10px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <label className="flex items-center justify-between py-2 px-3 rounded-[10px] bg-[#0a0f0d] border border-[#1f2b24] text-[11px] text-[#d5ded6]">
                <span>السؤال مفعّل ويظهر في التحدي اليومي</span>
                <input
                  type="checkbox"
                  checked={qActive}
                  onChange={(e) => setQActive(e.target.checked)}
                  className="w-4 h-4 accent-[#3ca77a]"
                />
              </label>

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
              >
                {saving ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={15} />
                )}
                <span>{editingId ? 'حفظ التعديلات' : 'إضافة السؤال'}</span>
              </button>
            </form>
          )}

          {/* نموذج استيراد JSON */}
          {showImport && (
            <form
              onSubmit={handleBulkImport}
              className="rounded-[18px] border border-[#4a3e23] bg-[#12100b] p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[13px] font-bold text-[#f0d89d]">
                  استيراد مجموعة أسئلة (JSON)
                </h3>
                <button
                  type="button"
                  onClick={() => setShowImport(false)}
                  className="text-[11px] text-[#93a098]"
                >
                  إغلاق
                </button>
              </div>
              <p className="text-[10px] text-[#b8aa86] leading-[1.7]">
                الصق مصفوفة JSON تحتوي كل وحدة على: category, difficulty, question, options (4 عناصر), correctIndex (0..3), explanation, wrongOptionsNote, reference.
              </p>
              <textarea
                dir="ltr"
                required
                rows={5}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                placeholder='[{"category":"القرآن الكريم وعلومه","difficulty":"سهل","question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","wrongOptionsNote":"...","reference":"..."}]'
                className="w-full bg-[#080a09] border border-[#3a311e] rounded-[10px] p-2.5 text-[11px] text-[#f1f2ec] focus:outline-none focus:border-[#c9ad72]"
              />
              <button
                type="submit"
                disabled={importing}
                className="w-full min-h-[42px] rounded-[11px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-1.5"
              >
                {importing && <LoaderCircle size={14} className="animate-spin" />}
                <span>بدء الاستيراد للبنك</span>
              </button>
            </form>
          )}

          {/* البحث والفلاتر */}
          <div className="space-y-2">
            <div className="flex gap-2">
              <div className="flex-1 flex items-center gap-2 bg-[#101613] border border-[#223029] rounded-[12px] px-3 h-10">
                <Search size={15} className="text-[#839188]" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setPage(1);
                      void loadQuestions(1);
                    }
                  }}
                  placeholder="ابحث في نص السؤال أو المرجع..."
                  className="flex-1 bg-transparent text-[11px] text-[#f1f2ec] focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  void loadQuestions(1);
                }}
                className="px-3.5 rounded-[12px] bg-[#172f24] border border-[#2d5843] text-[#a5e1bd] text-[11px] font-bold"
              >
                بحث
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <CustomSelectSheet
                ariaLabel="تصفية القسم"
                value={filterCategory}
                options={['الكل', ...QUIZ_CATEGORIES].map((c) => ({
                  value: c,
                  label: c,
                }))}
                onChange={(val) => {
                  setPage(1);
                  setFilterCategory(val);
                }}
                title="القسم"
                searchable={false}
                triggerClassName="w-full min-h-[38px] bg-[#101613] border border-[#223029] rounded-[10px] px-2 text-[10px] text-[#e1e8e3]"
              />
              <CustomSelectSheet
                ariaLabel="تصفية الصعوبة"
                value={filterDifficulty}
                options={['الكل', ...DIFFICULTIES].map((d) => ({
                  value: d,
                  label: d,
                }))}
                onChange={(val) => {
                  setPage(1);
                  setFilterDifficulty(val);
                }}
                title="الصعوبة"
                searchable={false}
                triggerClassName="w-full min-h-[38px] bg-[#101613] border border-[#223029] rounded-[10px] px-2 text-[10px] text-[#e1e8e3]"
              />
              <CustomSelectSheet
                ariaLabel="تصفية الحالة"
                value={filterStatus}
                options={[
                  { value: 'all', label: 'كل الحالات' },
                  { value: 'active', label: 'المفعل فقط' },
                  { value: 'disabled', label: 'المعطّل فقط' },
                ]}
                onChange={(val) => {
                  setPage(1);
                  setFilterStatus(val as 'all' | 'active' | 'disabled');
                }}
                title="الحالة"
                searchable={false}
                triggerClassName="w-full min-h-[38px] bg-[#101613] border border-[#223029] rounded-[10px] px-2 text-[10px] text-[#e1e8e3]"
              />
            </div>
          </div>

          {/* قائمة الأسئلة */}
          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] divide-y divide-[#1c2621]">
            {loading ? (
              <div className="p-8 text-center">
                <LoaderCircle size={20} className="animate-spin text-[#55c69a] mx-auto" />
              </div>
            ) : questions.length === 0 ? (
              <div className="p-8 text-center text-[12px] text-[#839188]">
                لا توجد أسئلة مطابقة للتصفية الحالية.
              </div>
            ) : (
              questions.map((item) => (
                <div key={item.id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] mb-1">
                        <span className="text-[#55c69a] font-semibold">
                          {item.category}
                        </span>
                        <span className="text-[#55645c]">·</span>
                        <span className="text-[#c9ad72]">{item.difficulty}</span>
                        <span className="text-[#55645c]">·</span>
                        <span
                          className={
                            item.is_active ? 'text-[#83d2a7]' : 'text-[#e08989]'
                          }
                        >
                          {item.is_active ? 'مفعل' : 'معطّل'}
                        </span>
                      </div>
                      <b className="block text-[12px] text-[#f1f2ec] leading-[1.6]">
                        {item.question}
                      </b>
                      <small className="block text-[10px] text-[#8fa096] mt-1">
                        الصحيح: {item.options[item.correct_index]} · المرجع: {item.reference}
                      </small>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(item)}
                        title={item.is_active ? 'تعطيل السؤال' : 'تفعيل السؤال'}
                        className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#223029] bg-[#131b17] text-[#c9ad72] grid place-items-center"
                      >
                        {item.is_active ? <Eye size={14} /> : <EyeOff size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        title="تعديل"
                        className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#223029] bg-[#131b17] text-[#a5e1bd] grid place-items-center"
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteQuestion(item)}
                        title="حذف"
                        className="min-w-[36px] min-h-[36px] rounded-[9px] border border-[#3a2225] bg-[#1d1214] text-[#e07a7a] grid place-items-center"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#9eb0a5]">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="min-h-[36px] px-3 rounded-[9px] border border-[#24332b] bg-[#111915] disabled:opacity-40"
              >
                السابقة
              </button>
              <span className="tabular-nums">
                صفحة {page} من {totalPages} (إجمالي النتائج: {total})
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="min-h-[36px] px-3 rounded-[9px] border border-[#24332b] bg-[#111915] disabled:opacity-40"
              >
                التالية
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
