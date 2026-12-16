import React, { useRef, useState } from 'react';
import {
  Save,
  Sparkles,
  FilePlus2,
  Loader2,
  Check,
  Trash2,
  ArrowRight,
  Zap,
  CopyPlus,
} from 'lucide-react';
import type { Exam, ExamQuestion, GradeLevel, QuestionType } from '../types/exam';
import { extractAnswerKeyApi } from '../lib/apiClient';

interface ExamKeyEditorProps {
  exams: Exam[];
  activeExam: Exam;
  currentUserUid: string;
  defaultTeacherName?: string;
  defaultSubject?: string;
  defaultSchoolName?: string;
  onSelectExam: (examId: string) => void;
  onSaveExam: (exam: Exam, isNew?: boolean) => Promise<void> | void;
  onDeleteExam: (examId: string) => Promise<void> | void;
  onProceedToScan: () => void;
  isSaving?: boolean;
}

export const ExamKeyEditor: React.FC<ExamKeyEditorProps> = ({
  exams,
  activeExam,
  currentUserUid,
  defaultTeacherName = '',
  defaultSubject = '',
  defaultSchoolName = '',
  onSelectExam,
  onSaveExam,
  onDeleteExam,
  onProceedToScan,
  isSaving = false,
}) => {
  const [draft, setDraft] = useState<Exam>(activeExam);
  const [batchMcText, setBatchMcText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastLoadedIdRef = useRef<string>(activeExam.id);
  const userEditedRef = useRef<boolean>(false);
  const onSaveExamRef = useRef(onSaveExam);
  onSaveExamRef.current = onSaveExam;

  React.useEffect(() => {
    lastLoadedIdRef.current = activeExam.id;
    userEditedRef.current = false;
    setDraft(activeExam);
  }, [activeExam.id]);

  // Auto-sync and persist changes when teacher edits biodata, weights, or keys
  React.useEffect(() => {
    if (!userEditedRef.current) return;
    if (draft.id !== activeExam.id) return;
    if (!draft.title.trim() || !draft.subject.trim() || !draft.className.trim()) {
      return;
    }
    const timer = setTimeout(() => {
      userEditedRef.current = false;
      onSaveExamRef.current(draft, false);
    }, 1000);
    return () => clearTimeout(timer);
  }, [draft, activeExam.id]);

  const updateDraft = (updater: Exam | ((prev: Exam) => Exam)) => {
    userEditedRef.current = true;
    setDraft(updater);
  };

  const mcQuestions = draft.questions
    .filter((q) => q.type === 'multiple_choice')
    .sort((a, b) => a.number - b.number);
  const matchQuestions = draft.questions
    .filter((q) => q.type === 'matching')
    .sort((a, b) => a.number - b.number);
  const essayQuestions = draft.questions
    .filter((q) => q.type === 'essay')
    .sort((a, b) => a.number - b.number);

  const mcDefaultWeight = mcQuestions[0]?.maxScore ?? 1;
  const matchDefaultWeight = matchQuestions[0]?.maxScore ?? 3;
  const essayDefaultWeight = essayQuestions[0]?.maxScore ?? 20;

  const totalMaxScore = Number(
    draft.questions
      .reduce((sum, q) => sum + (Number(q.maxScore) || 0), 0)
      .toFixed(2)
  );

  const mcLetters =
    draft.mcOptionsCount === 4
      ? ['A', 'B', 'C', 'D']
      : ['A', 'B', 'C', 'D', 'E'];

  const matchColCount = Math.min(20, Math.max(4, draft.matchingOptionsCount || 11));
  const matchLetters = Array.from({ length: matchColCount }, (_, i) =>
    String.fromCharCode(65 + i)
  );

  const rebuildSectionCount = (
    type: QuestionType,
    targetCountRaw: number,
    defaultWeight: number
  ) => {
    const maxCap = type === 'multiple_choice' ? 60 : type === 'matching' ? 30 : 20;
    const targetCount = Math.min(maxCap, Math.max(0, Math.round(targetCountRaw || 0)));

    const otherQuestions = draft.questions.filter((q) => q.type !== type);
    if (targetCount === 0 && otherQuestions.length === 0) return;

    const existingOfType = draft.questions
      .filter((q) => q.type === type)
      .sort((a, b) => a.number - b.number);

    const rebuilt: ExamQuestion[] = Array.from({ length: targetCount }, (_, i) => {
      const existing = existingOfType[i];
      if (existing) {
        return { ...existing, number: i + 1 };
      }
      const prefix =
        type === 'multiple_choice'
          ? 'mc'
          : type === 'matching'
            ? 'match'
            : 'essay';
      return {
        id: `${prefix}_${Date.now()}_${i + 1}`,
        number: i + 1,
        type,
        prompt:
          type === 'multiple_choice'
            ? `Pilihan Ganda No. ${i + 1}`
            : type === 'matching'
              ? `Menjodohkan No. ${i + 1}`
              : `Pertanyaan Essay No. ${i + 1}`,
        maxScore: defaultWeight > 0 ? defaultWeight : 1,
        correctAnswer:
          type === 'multiple_choice'
            ? 'A'
            : type === 'matching'
              ? 'A'
              : 'Poin kunci jawaban essay...',
        matchingLeft: type === 'matching' ? `Premis ${i + 1}` : '',
        rubricNotes: '',
      };
    });

    const nextMc = type === 'multiple_choice' ? rebuilt : mcQuestions;
    const nextMatch = type === 'matching' ? rebuilt : matchQuestions;
    const nextEssay = type === 'essay' ? rebuilt : essayQuestions;

    updateDraft((prev) => ({
      ...prev,
      questions: [...nextMc, ...nextMatch, ...nextEssay].slice(0, 100),
    }));
  };

  const applySectionWeight = (type: QuestionType, weightRaw: number) => {
    const safeWeight = Math.min(1000, Math.max(0.5, Number(weightRaw) || 1));
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.type === type ? { ...q, maxScore: safeWeight } : q
      ),
    }));
  };

  const updateQuestion = (id: string, patch: Partial<ExamQuestion>) => {
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) =>
        q.id === id ? { ...q, ...patch } : q
      ),
    }));
  };

  const applyBatchMcKeys = () => {
    const cleaned = batchMcText.toUpperCase().replace(/[^A-E]/g, '');
    if (!cleaned) return;
    const validSet = new Set(mcLetters);
    let idx = 0;
    updateDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.type !== 'multiple_choice') return q;
        const ch = cleaned[idx];
        idx += 1;
        if (ch && validSet.has(ch)) {
          return { ...q, correctAnswer: ch };
        }
        return q;
      }),
    }));
    setBatchMcText('');
  };

  const handleCreateNewExam = async () => {
    const stamp = Date.now();
    const newExam: Exam = {
      id: `exam_${stamp}`,
      ownerId: currentUserUid,
      title: 'Asesmen Mapel Baru',
      subject: defaultSubject || 'Mata Pelajaran Baru',
      teacherName: defaultTeacherName || '',
      gradeLevel: '10',
      className: 'X-A',
      schoolName: draft.schoolName || defaultSchoolName || '',
      passingScore: 75,
      mcOptionsCount: 5,
      matchingOptionsCount: 11,
      questions: [
        ...Array.from({ length: 10 }, (_, i): ExamQuestion => ({
          id: `mc_${stamp}_${i + 1}`,
          number: i + 1,
          type: 'multiple_choice',
          prompt: `Pilihan Ganda No. ${i + 1}`,
          maxScore: 2,
          correctAnswer: 'A',
        })),
        ...Array.from({ length: 5 }, (_, i): ExamQuestion => ({
          id: `match_${stamp}_${i + 1}`,
          number: i + 1,
          type: 'matching',
          prompt: `Menjodohkan No. ${i + 1}`,
          matchingLeft: `Premis ${i + 1}`,
          maxScore: 4,
          correctAnswer: 'A',
        })),
        ...Array.from({ length: 2 }, (_, i): ExamQuestion => ({
          id: `essay_${stamp}_${i + 1}`,
          number: i + 1,
          type: 'essay',
          prompt: `Pertanyaan Essay No. ${i + 1}`,
          maxScore: 30,
          correctAnswer: 'Tuliskan poin-poin jawaban benar di sini.',
          rubricNotes: '',
        })),
      ],
    };
    userEditedRef.current = false;
    setDraft(newExam);
    await onSaveExam(newExam, true);
  };

  const handleSaveAsNewTemplate = async () => {
    const clonedExam: Exam = {
      ...draft,
      ownerId: currentUserUid,
      id: `exam_${Date.now()}`,
      title: `${draft.title} (Salinan)`.slice(0, 150),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    userEditedRef.current = false;
    setDraft(clonedExam);
    await onSaveExam(clonedExam, true);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleExtractKeyFromImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setExtractError('');
    setExtracting(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const data = await extractAnswerKeyApi({
        imageBase64: dataUrl,
        mimeType: file.type || 'image/jpeg',
      });
      if (!Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error('Tidak ditemukan daftar soal pada gambar.');
      }
      updateDraft((prev) => ({
        ...prev,
        title: data.title || prev.title,
        subject: data.subject || prev.subject,
        questions: data.questions,
      }));
    } catch (err: unknown) {
      setExtractError(
        err instanceof Error ? err.message : 'Gagal membaca gambar kunci soal.'
      );
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async (andScan = false) => {
    userEditedRef.current = false;
    await onSaveExam(draft, false);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2200);
    if (andScan) {
      onProceedToScan();
    }
  };

  const mcColumns: ExamQuestion[][] = [];
  for (let i = 0; i < mcQuestions.length; i += 10) {
    mcColumns.push(mcQuestions.slice(i, i + 10));
  }

  return (
    <div className="space-y-6">
      {/* Saved Subject Templates Switcher */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-slate-500">
              Template Pengaturan Mapel Tersimpan ({exams.length} paket)
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={activeExam.id}
                onChange={(e) => onSelectExam(e.target.value)}
                className="px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600 max-w-md truncate"
              >
                {exams.map((ex) => {
                  const displayTitle =
                    ex.id === draft.id ? draft.title || 'Tanpa Judul' : ex.title;
                  const displaySubject =
                    ex.id === draft.id ? draft.subject : ex.subject;
                  const displayGrade =
                    ex.id === draft.id ? draft.gradeLevel : ex.gradeLevel;
                  return (
                    <option key={ex.id} value={ex.id}>
                      {displayTitle} — {displaySubject} (Kelas {displayGrade})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={handleCreateNewExam}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <FilePlus2 className="w-4 h-4 text-sky-600" />
                Buat Mapel Baru
              </button>
              <button
                type="button"
                onClick={handleSaveAsNewTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                title="Simpan pengaturan saat ini sebagai template baru"
              >
                <CopyPlus className="w-4 h-4 text-slate-500" />
                Simpan Jadi Template Baru
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleExtractKeyFromImage}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={extracting}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {extracting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {extracting ? 'Membaca Foto Kunci...' : 'Impor Kunci dari Foto'}
            </button>

            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {savedNotice ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600" />
                  Template Tersimpan
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  {isSaving ? 'Menyimpan...' : 'Simpan Pengaturan'}
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
            >
              Simpan & Scan Jawaban
              <ArrowRight className="w-4 h-4" />
            </button>

            {exams.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteExam(draft.id)}
                className="p-2 text-slate-400 hover:text-red-600 rounded-lg transition-colors"
                title="Hapus paket mapel ini"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Quick Template Tabs for Reusing Saved Mapel Settings */}
        {exams.length > 1 && (
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500 mr-1">
              Gunakan kembali:
            </span>
            {exams.map((ex) => {
              const isSelected = ex.id === activeExam.id;
              const labelTitle = isSelected ? draft.title : ex.title;
              const labelSubject = isSelected ? draft.subject : ex.subject;
              const labelGrade = isSelected ? draft.gradeLevel : ex.gradeLevel;
              return (
                <button
                  key={ex.id}
                  type="button"
                  onClick={() => onSelectExam(ex.id)}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-sky-50 border-sky-300 text-sky-900 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {labelSubject} · Kls {labelGrade} ({labelTitle})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {extractError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {extractError}
        </div>
      )}

      {/* Langkah 1: Pengaturan Biodata Asesmen */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              01. Biodata Mata Pelajaran & Pengampu
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Nama mapel, judul ujian, dan kelas tersinkronisasi otomatis ke menu Scan Lembar Jawab serta Rekap & Ekspor.
            </p>
          </div>
          <div className="text-xs text-slate-600 font-medium">
            Paket Aktif: <span className="text-slate-900 font-semibold">{draft.title}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Judul Ujian / Asesmen (Sinkron ke Paket Aktif)
            </label>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => updateDraft({ ...draft, title: e.target.value })}
              placeholder="Contoh: Asesmen Sumatif Akhir Semester (ASAS)"
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Nama Mata Pelajaran
            </label>
            <input
              type="text"
              value={draft.subject}
              onChange={(e) => updateDraft({ ...draft, subject: e.target.value })}
              placeholder="Contoh: Biologi / Matematika"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Guru Pengampu
            </label>
            <input
              type="text"
              value={draft.teacherName}
              onChange={(e) =>
                updateDraft({ ...draft, teacherName: e.target.value })
              }
              placeholder="Contoh: Ibu Siti Aminah, S.Pd."
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Tingkat Kelas (10 / 11 / 12)
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(['10', '11', '12'] as GradeLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => updateDraft({ ...draft, gradeLevel: lvl })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    draft.gradeLevel === lvl
                      ? 'bg-white text-slate-900 shadow-sm font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Kelas {lvl}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              Rombel / Nama Kelas
            </label>
            <input
              type="text"
              value={draft.className}
              onChange={(e) => updateDraft({ ...draft, className: e.target.value })}
              placeholder="Contoh: XI IPA 2"
              className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">
                Sekolah / Madrasah
              </label>
              <input
                type="text"
                value={draft.schoolName}
                onChange={(e) =>
                  updateDraft({ ...draft, schoolName: e.target.value })
                }
                placeholder="Nama Madrasah/SMA"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">
                KKM (%)
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={draft.passingScore}
                onChange={(e) =>
                  updateDraft({
                    ...draft,
                    passingScore: Math.min(
                      100,
                      Math.max(0, Number(e.target.value) || 0)
                    ),
                  })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Langkah 2: Pengaturan Jumlah Soal, Opsi & Bobot */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-display font-semibold text-slate-900">
              02. Struktur Soal, Opsi Jawaban & Bobot Nilai
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Atur jumlah soal, pilihan opsi (A–D atau A–E), serta bobot poin tiap bagian. Poin per nomor juga bisa disesuaikan manual di bawah.
            </p>
          </div>
          <div className="text-xs font-medium text-slate-700 shrink-0">
            Total:{' '}
            <strong className="font-mono tabular-nums text-slate-900">
              {draft.questions.length}
            </strong>{' '}
            soal ·{' '}
            <strong className="font-mono tabular-nums text-sky-700">
              {totalMaxScore}
            </strong>{' '}
            poin maksimal
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* I. Pilihan Ganda Config */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-slate-50/40">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                I. Pilihan Ganda
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {mcQuestions.reduce((s, q) => s + q.maxScore, 0)} poin
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Jumlah Soal
                </label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={mcQuestions.length}
                  onChange={(e) =>
                    rebuildSectionCount(
                      'multiple_choice',
                      Number(e.target.value),
                      mcDefaultWeight
                    )
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Bobot / Soal
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  value={mcDefaultWeight}
                  onChange={(e) =>
                    applySectionWeight(
                      'multiple_choice',
                      Number(e.target.value)
                    )
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-600">
                Opsi Jawaban PG
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() =>
                    updateDraft((prev) => ({
                      ...prev,
                      mcOptionsCount: 4,
                      questions: prev.questions.map((q) =>
                        q.type === 'multiple_choice' &&
                        q.correctAnswer.trim().toUpperCase() === 'E'
                          ? { ...q, correctAnswer: 'D' }
                          : q
                      ),
                    }))
                  }
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    draft.mcOptionsCount === 4
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  A – D (4 Opsi)
                </button>
                <button
                  type="button"
                  onClick={() => updateDraft({ ...draft, mcOptionsCount: 5 })}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                    draft.mcOptionsCount === 5
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  A – E (5 Opsi)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[10, 25, 35, 40, 50].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    rebuildSectionCount(
                      'multiple_choice',
                      preset,
                      mcDefaultWeight
                    )
                  }
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors ${
                    mcQuestions.length === preset
                      ? 'bg-sky-50 border-sky-300 text-sky-800 font-semibold'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset} soal
                </button>
              ))}
            </div>
          </div>

          {/* II. Menjodohkan Config */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-slate-50/40">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                II. Menjodohkan
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {matchQuestions.reduce((s, q) => s + q.maxScore, 0)} poin
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Jumlah Soal
                </label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  value={matchQuestions.length}
                  onChange={(e) =>
                    rebuildSectionCount(
                      'matching',
                      Number(e.target.value),
                      matchDefaultWeight
                    )
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Bobot / Soal
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={100}
                  step={0.5}
                  value={matchDefaultWeight}
                  onChange={(e) =>
                    applySectionWeight('matching', Number(e.target.value))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-600 mb-1">
                Kolom Pilihan Huruf LJK
              </label>
              <select
                value={matchColCount}
                onChange={(e) => {
                  const nextCount = Number(e.target.value);
                  const maxCode = 64 + nextCount;
                  updateDraft((prev) => ({
                    ...prev,
                    matchingOptionsCount: nextCount,
                    questions: prev.questions.map((q) => {
                      if (q.type !== 'matching') return q;
                      const ch = q.correctAnswer.trim().toUpperCase();
                      if (ch.length === 1 && ch.charCodeAt(0) > maxCode) {
                        return { ...q, correctAnswer: 'A' };
                      }
                      return q;
                    }),
                  }));
                }}
                className="w-full px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
              >
                <option value={5}>A – E (5 Kolom)</option>
                <option value={8}>A – H (8 Kolom)</option>
                <option value={10}>A – J (10 Kolom)</option>
                <option value={11}>A – K (11 Kolom — Standar LJK)</option>
                <option value={15}>A – O (15 Kolom)</option>
              </select>
            </div>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[0, 5, 10, 15].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    rebuildSectionCount('matching', preset, matchDefaultWeight)
                  }
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors ${
                    matchQuestions.length === preset
                      ? 'bg-sky-50 border-sky-300 text-sky-800 font-semibold'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset} soal
                </button>
              ))}
            </div>
          </div>

          {/* III. Essay Config */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-4 bg-slate-50/40">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                III. Uraian / Essay
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {essayQuestions.reduce((s, q) => s + q.maxScore, 0)} poin
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Jumlah Soal
                </label>
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={essayQuestions.length}
                  onChange={(e) =>
                    rebuildSectionCount(
                      'essay',
                      Number(e.target.value),
                      essayDefaultWeight
                    )
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  Bobot / Soal
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={essayDefaultWeight}
                  onChange={(e) =>
                    applySectionWeight('essay', Number(e.target.value))
                  }
                  className="w-full px-3 py-1.5 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Soal essay dikoreksi otomatis oleh AI sesuai kunci & rubrik, serta poinnya dapat diatur kembali secara manual setelah scan.
            </p>

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[0, 2, 5, 10].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    rebuildSectionCount('essay', preset, essayDefaultWeight)
                  }
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors ${
                    essayQuestions.length === preset
                      ? 'bg-sky-50 border-sky-300 text-sky-800 font-semibold'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {preset} soal
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Langkah 3: Setting Kunci Jawaban (LJK Visual Grid) */}
      <section className="space-y-6">
        {mcQuestions.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-display font-semibold text-slate-900">
                  03A. Kunci Jawaban I. Pilihan Ganda ({mcQuestions.length} Soal)
                </h3>
                <p className="text-xs text-slate-500">
                  Klik huruf kunci jawaban tiap nomor atau atur poin manual per nomor di sebelah kanan.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={batchMcText}
                  onChange={(e) => setBatchMcText(e.target.value)}
                  placeholder="Isi cepat: CADBEAC..."
                  className="w-44 px-2.5 py-1.5 text-xs font-mono uppercase bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                />
                <button
                  type="button"
                  onClick={applyBatchMcKeys}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Zap className="w-3.5 h-3.5 text-sky-600" />
                  Terapkan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              {mcColumns.map((col, colIdx) => (
                <div
                  key={colIdx}
                  className="border border-slate-200 rounded-lg divide-y divide-slate-100 overflow-hidden"
                >
                  {col.map((q) => (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-white hover:bg-slate-50/70"
                    >
                      <span className="w-6 text-xs font-mono font-semibold tabular-nums text-slate-700">
                        {q.number}.
                      </span>
                      <div className="flex items-center gap-1">
                        {mcLetters.map((letter) => (
                          <button
                            key={letter}
                            type="button"
                            onClick={() =>
                              updateQuestion(q.id, { correctAnswer: letter })
                            }
                            className={`w-7 h-7 text-xs font-mono font-semibold rounded border transition-colors ${
                              q.correctAnswer.toUpperCase() === letter
                                ? 'bg-sky-600 border-sky-600 text-white'
                                : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {letter}
                          </button>
                        ))}
                      </div>
                      <input
                        type="number"
                        min={0.5}
                        max={100}
                        step={0.5}
                        value={q.maxScore}
                        onChange={(e) =>
                          updateQuestion(q.id, {
                            maxScore: Math.max(0.5, Number(e.target.value) || 1),
                          })
                        }
                        title={`Bobot poin PG No. ${q.number}`}
                        className="w-12 px-1.5 py-1 text-[11px] font-mono tabular-nums text-right text-slate-700 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {matchQuestions.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-display font-semibold text-slate-900">
                03B. Kunci Jawaban II. Menjodohkan ({matchQuestions.length} Soal)
              </h3>
              <p className="text-xs text-slate-500">
                Klik huruf pasangan (A–{matchLetters[matchLetters.length - 1]}) sesuai matriks Lembar Jawab dan atur poin manual jika diperlukan.
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-center text-xs">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-slate-700 font-semibold">
                    <th className="py-2 px-3 border-x border-slate-200 w-14">
                      No.
                    </th>
                    {matchLetters.map((letter) => (
                      <th
                        key={letter}
                        className="py-2 px-1 border-r border-slate-200 font-mono min-w-[36px]"
                      >
                        {letter}
                      </th>
                    ))}
                    <th className="py-2 px-3 border-r border-slate-200 w-24">
                      Poin
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {matchQuestions.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50/70">
                      <td className="py-1.5 px-3 border-x border-slate-200 font-mono font-semibold tabular-nums text-slate-900">
                        {q.number}
                      </td>
                      {matchLetters.map((letter) => {
                        const selected = q.correctAnswer.toUpperCase() === letter;
                        return (
                          <td
                            key={letter}
                            className="p-1 border-r border-slate-200"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                updateQuestion(q.id, { correctAnswer: letter })
                              }
                              aria-label={`Menjodohkan nomor ${q.number} kunci ${letter}`}
                              className={`w-7 h-7 rounded font-mono font-semibold transition-colors ${
                                selected
                                  ? 'bg-sky-600 text-white'
                                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                              }`}
                            >
                              {selected ? '✕' : letter}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-1.5 px-2 border-r border-slate-200">
                        <input
                          type="number"
                          min={0.5}
                          max={100}
                          step={0.5}
                          value={q.maxScore}
                          onChange={(e) =>
                            updateQuestion(q.id, {
                              maxScore: Math.max(0.5, Number(e.target.value) || 1),
                            })
                          }
                          className="w-16 px-2 py-1 text-xs font-mono tabular-nums text-center bg-slate-50 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {essayQuestions.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h3 className="text-base font-display font-semibold text-slate-900">
                03C. Kunci & Rubrik III. Essay / Uraian ({essayQuestions.length} Soal)
              </h3>
              <p className="text-xs text-slate-500">
                Masukkan kunci jawaban atau kata kunci yang menjadi acuan AI saat mengoreksi tulisan tangan siswa.
              </p>
            </div>

            <div className="space-y-4">
              {essayQuestions.map((q) => (
                <div
                  key={q.id}
                  className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                      Essay No. {q.number}
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-slate-600">
                        Bobot Maksimal:
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        step={1}
                        value={q.maxScore}
                        onChange={(e) =>
                          updateQuestion(q.id, {
                            maxScore: Math.max(1, Number(e.target.value) || 10),
                          })
                        }
                        className="w-20 px-2.5 py-1 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                      />
                      <span className="text-xs text-slate-500">poin</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Pertanyaan / Topik Soal (Opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={q.prompt}
                        onChange={(e) =>
                          updateQuestion(q.id, { prompt: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Kunci Jawaban Acuan AI
                      </label>
                      <textarea
                        rows={2}
                        value={q.correctAnswer}
                        onChange={(e) =>
                          updateQuestion(q.id, {
                            correctAnswer: e.target.value,
                          })
                        }
                        className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Rubrik / Pembagian Poin (Opsional)
                    </label>
                    <input
                      type="text"
                      value={q.rubricNotes || ''}
                      onChange={(e) =>
                        updateQuestion(q.id, { rubricNotes: e.target.value })
                      }
                      placeholder="Contoh: Menyebutkan definisi (10 poin), menyebutkan contoh (15 poin)"
                      className="w-full px-3 py-1.5 text-xs text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
