import React, { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertCircle,
  RotateCcw,
  FileDown,
  FileSpreadsheet,
  Save,
  ZoomIn,
  ZoomOut,
  PencilLine,
  Download,
} from 'lucide-react';
import type { Exam, GradedAnswer, QuestionType, StudentSubmission } from '../types/exam';
import {
  exportSingleSubmissionToExcel,
  exportSingleSubmissionToPdf,
} from '../lib/exportUtils';
import { downloadDataUrl } from '../lib/imageEnhancer';

interface SubmissionReviewProps {
  exam: Exam;
  submission: StudentSubmission;
  onUpdateSubmission: (updated: StudentSubmission) => Promise<void> | void;
  onClose?: () => void;
  isSaving?: boolean;
}

type FilterType = 'all' | QuestionType | 'needs_review';

export const SubmissionReview: React.FC<SubmissionReviewProps> = ({
  exam,
  submission,
  onUpdateSubmission,
  onClose,
  isSaving = false,
}) => {
  const [filter, setFilter] = useState<FilterType>('all');
  const [zoomed, setZoomed] = useState(false);

  const mcLetters =
    exam.mcOptionsCount === 4
      ? ['A', 'B', 'C', 'D']
      : ['A', 'B', 'C', 'D', 'E'];

  const matchColCount = Math.min(
    20,
    Math.max(4, exam.matchingOptionsCount || 11)
  );
  const matchLetters = Array.from({ length: matchColCount }, (_, i) =>
    String.fromCharCode(65 + i)
  );

  const handleScoreChange = (
    questionId: string,
    newScoreRaw: number,
    explicitCorrect?: boolean
  ) => {
    const nextAnswers: GradedAnswer[] = submission.answers.map((ans) => {
      if (ans.questionId !== questionId) return ans;
      const clamped = Math.max(
        0,
        Math.min(ans.maxScore, Number(newScoreRaw.toFixed(2)))
      );
      const isCorrect =
        explicitCorrect !== undefined
          ? explicitCorrect
          : ans.type === 'essay'
            ? clamped >= ans.maxScore * 0.6
            : clamped >= ans.maxScore;

      return {
        ...ans,
        score: clamped,
        isCorrect,
        isManuallyEdited:
          clamped !== ans.aiScore || ans.teacherNote.trim().length > 0,
      };
    });

    recomputeAndEmit(nextAnswers, submission);
  };

  const handlePickLetterAnswer = (questionId: string, letter: string) => {
    const nextAnswers: GradedAnswer[] = submission.answers.map((ans) => {
      if (ans.questionId !== questionId) return ans;
      const keyUpper = ans.correctAnswer.trim().toUpperCase();
      const matched = letter.toUpperCase() === keyUpper;
      const nextScore = matched ? ans.maxScore : 0;
      return {
        ...ans,
        studentAnswer: letter,
        isCorrect: matched,
        score: nextScore,
        isManuallyEdited: true,
      };
    });

    recomputeAndEmit(nextAnswers, submission);
  };

  const handleResetToAi = (questionId: string) => {
    const nextAnswers: GradedAnswer[] = submission.answers.map((ans) => {
      if (ans.questionId !== questionId) return ans;
      const isCorrect =
        ans.type === 'essay'
          ? ans.aiScore >= ans.maxScore * 0.6
          : ans.aiScore >= ans.maxScore;
      return {
        ...ans,
        score: ans.aiScore,
        isCorrect,
        isManuallyEdited: false,
        teacherNote: '',
      };
    });

    recomputeAndEmit(nextAnswers, submission);
  };

  const handleNoteChange = (questionId: string, teacherNote: string) => {
    const nextAnswers: GradedAnswer[] = submission.answers.map((ans) => {
      if (ans.questionId !== questionId) return ans;
      return {
        ...ans,
        teacherNote,
        isManuallyEdited:
          ans.score !== ans.aiScore || teacherNote.trim().length > 0,
      };
    });
    recomputeAndEmit(nextAnswers, submission);
  };

  const handleStudentAnswerEdit = (questionId: string, studentAnswer: string) => {
    const nextAnswers: GradedAnswer[] = submission.answers.map((ans) => {
      if (ans.questionId !== questionId) return ans;
      if (ans.type !== 'essay') {
        const cleaned = studentAnswer.trim().toUpperCase();
        const keyUpper = ans.correctAnswer.trim().toUpperCase();
        if (cleaned.length === 1 && /^[A-Z]$/.test(cleaned)) {
          const matched = cleaned === keyUpper;
          return {
            ...ans,
            studentAnswer: cleaned,
            isCorrect: matched,
            score: matched ? ans.maxScore : 0,
            isManuallyEdited: true,
          };
        }
      }
      return {
        ...ans,
        studentAnswer,
        isManuallyEdited: true,
      };
    });
    recomputeAndEmit(nextAnswers, submission);
  };

  const handleIdentityChange = (
    field: 'studentName' | 'studentIdNumber' | 'className',
    value: string
  ) => {
    onUpdateSubmission({
      ...submission,
      [field]: value,
    });
  };

  const activeScanVariant = submission.scanVariant || 'enhanced';
  const hasBothScanModels = Boolean(
    submission.enhancedImageUrl && submission.originalImageUrl
  );

  const handleSelectScanVariant = (variant: 'enhanced' | 'original') => {
    const nextUrl =
      variant === 'original'
        ? submission.originalImageUrl || submission.previewImageUrl
        : submission.enhancedImageUrl || submission.previewImageUrl;
    onUpdateSubmission({
      ...submission,
      scanVariant: variant,
      previewImageUrl: nextUrl,
    });
  };

  const recomputeAndEmit = (
    nextAnswers: GradedAnswer[],
    base: StudentSubmission
  ) => {
    let mcScore = 0;
    let mcMaxScore = 0;
    let matchingScore = 0;
    let matchingMaxScore = 0;
    let essayScore = 0;
    let essayMaxScore = 0;
    let manualOverrideCount = 0;

    for (const ans of nextAnswers) {
      if (ans.type === 'multiple_choice') {
        mcScore += ans.score;
        mcMaxScore += ans.maxScore;
      } else if (ans.type === 'matching') {
        matchingScore += ans.score;
        matchingMaxScore += ans.maxScore;
      } else {
        essayScore += ans.score;
        essayMaxScore += ans.maxScore;
      }
      if (ans.isManuallyEdited) manualOverrideCount += 1;
    }

    const totalScore = Number((mcScore + matchingScore + essayScore).toFixed(2));
    const maxTotalScore = Number(
      (mcMaxScore + matchingMaxScore + essayMaxScore).toFixed(2)
    );
    const percentage =
      maxTotalScore > 0
        ? Number(((totalScore / maxTotalScore) * 100).toFixed(1))
        : 0;

    onUpdateSubmission({
      ...base,
      answers: nextAnswers,
      mcScore: Number(mcScore.toFixed(2)),
      mcMaxScore: Number(mcMaxScore.toFixed(2)),
      matchingScore: Number(matchingScore.toFixed(2)),
      matchingMaxScore: Number(matchingMaxScore.toFixed(2)),
      essayScore: Number(essayScore.toFixed(2)),
      essayMaxScore: Number(essayMaxScore.toFixed(2)),
      totalScore,
      maxTotalScore,
      percentage,
      passed: percentage >= exam.passingScore,
      manualOverrideCount,
      status: 'reviewed',
    });
  };

  const filteredAnswers = submission.answers.filter((ans) => {
    if (filter === 'all') return true;
    if (filter === 'needs_review') {
      return (
        ans.aiConfidence !== 'high' ||
        ans.type === 'essay' ||
        ans.isManuallyEdited
      );
    }
    return ans.type === filter;
  });

  const typeLabel = (t: QuestionType) =>
    t === 'multiple_choice'
      ? 'Pilihan Ganda'
      : t === 'matching'
        ? 'Menjodohkan'
        : 'Essay';

  const mcTotalCount = submission.answers.filter(
    (a) => a.type === 'multiple_choice'
  ).length;
  const mcCorrectCount = submission.answers.filter(
    (a) => a.type === 'multiple_choice' && a.isCorrect
  ).length;
  const matchTotalCount = submission.answers.filter(
    (a) => a.type === 'matching'
  ).length;
  const matchCorrectCount = submission.answers.filter(
    (a) => a.type === 'matching' && a.isCorrect
  ).length;

  return (
    <div className="space-y-6">
      {/* Header Metadata & Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Nama Siswa
              </label>
              <input
                type="text"
                value={submission.studentName}
                onChange={(e) =>
                  handleIdentityChange('studentName', e.target.value)
                }
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Mata Pelajaran
              </label>
              <input
                type="text"
                readOnly
                value={exam.subject}
                className="w-full px-3 py-2 text-sm font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg cursor-default"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Kelas
              </label>
              <input
                type="text"
                value={submission.className}
                onChange={(e) =>
                  handleIdentityChange('className', e.target.value)
                }
                className="w-full px-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {submission.previewImageUrl && (
              <button
                type="button"
                onClick={() =>
                  downloadDataUrl(
                    submission.previewImageUrl!,
                    `${submission.studentName.replace(/\s+/g, '_')}_Scan.jpg`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4 text-slate-500" />
                File Scan
              </button>
            )}
            <button
              type="button"
              onClick={() => exportSingleSubmissionToExcel(exam, submission)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Excel Siswa
            </button>
            <button
              type="button"
              onClick={() => exportSingleSubmissionToPdf(exam, submission)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 text-slate-500" />
              PDF Siswa
            </button>
            <button
              type="button"
              onClick={() =>
                onUpdateSubmission({ ...submission, status: 'reviewed' })
              }
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {isSaving ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
              >
                Tutup
              </button>
            )}
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
          <div className="space-y-1">
            <div className="text-xs text-slate-500">Nilai Akhir</div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
                {submission.percentage}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                ({submission.totalScore}/{submission.maxTotalScore})
              </span>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                submission.passed ? 'text-emerald-700' : 'text-red-700'
              }`}
            >
              {submission.passed ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Tuntas KKM ({exam.passingScore}%)
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5" />
                  Di Bawah KKM ({exam.passingScore}%)
                </>
              )}
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500">I. Pilihan Ganda</div>
            <div className="text-xl font-display font-semibold font-mono tabular-nums text-slate-900">
              {submission.mcScore}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {submission.mcMaxScore} poin
              </span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              Benar: <strong>{mcCorrectCount}</strong> / {mcTotalCount} soal
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500">II. Menjodohkan</div>
            <div className="text-xl font-display font-semibold font-mono tabular-nums text-slate-900">
              {submission.matchingScore}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {submission.matchingMaxScore} poin
              </span>
            </div>
            <div className="text-xs font-mono tabular-nums text-slate-600">
              Tepat: <strong>{matchCorrectCount}</strong> / {matchTotalCount} soal
            </div>
          </div>

          <div className="space-y-1">
            <div className="text-xs text-slate-500">III. Essay / Uraian</div>
            <div className="text-xl font-display font-semibold font-mono tabular-nums text-slate-900">
              {submission.essayScore}
              <span className="text-sm font-normal text-slate-400">
                {' '}
                / {submission.essayMaxScore} poin
              </span>
            </div>
            <div className="text-xs text-slate-500">
              {submission.manualOverrideCount > 0
                ? `${submission.manualOverrideCount} butir diedit manual`
                : 'Belum ada edit manual'}
            </div>
          </div>
        </div>

        {/* AI Diagnostic Summary */}
        <div className="pt-4 border-t border-slate-100">
          <div className="text-xs font-medium text-slate-500 mb-1">
            Ringkasan Analisis AI
          </div>
          <p className="text-sm text-slate-700 leading-relaxed">
            {submission.aiSummary}
          </p>
        </div>
      </div>

      {/* Main Split: Original Saved Scan + Interactive Per-Question Editor */}
      <div
        className={`grid gap-6 items-start ${
          submission.previewImageUrl
            ? 'grid-cols-1 xl:grid-cols-12'
            : 'grid-cols-1'
        }`}
      >
        {submission.previewImageUrl && (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden xl:sticky xl:top-6">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-200">
              <span className="text-xs font-medium text-slate-700">
                Model Hasil Scan Tersimpan
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    downloadDataUrl(
                      submission.previewImageUrl!,
                      `${submission.studentName.replace(/\s+/g, '_')}_${
                        activeScanVariant === 'original' ? 'Asli' : 'Diperbaiki'
                      }_Scan.jpg`
                    )
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Unduh
                </button>
                <button
                  type="button"
                  onClick={() => setZoomed(!zoomed)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800 whitespace-nowrap"
                >
                  {zoomed ? (
                    <>
                      <ZoomOut className="w-3.5 h-3.5" />
                      Perkecil
                    </>
                  ) : (
                    <>
                      <ZoomIn className="w-3.5 h-3.5" />
                      Perbesar
                    </>
                  )}
                </button>
              </div>
            </div>

            {hasBothScanModels && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">
                  Pilih Model Hasil Scan:
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/80 rounded-lg">
                  <button
                    type="button"
                    onClick={() => handleSelectScanVariant('enhanced')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeScanVariant === 'enhanced'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Diperbaiki Otomatis
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectScanVariant('original')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      activeScanVariant === 'original'
                        ? 'bg-white text-slate-900 shadow-sm font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Dokumen Asli
                  </button>
                </div>
              </div>
            )}

            <div className="bg-slate-100 max-h-[720px] overflow-auto p-3">
              <img
                src={submission.previewImageUrl}
                alt={`Lembar jawab ${submission.studentName}`}
                referrerPolicy="no-referrer"
                className={`rounded border border-slate-200 bg-white transition-transform duration-200 origin-top-left ${
                  zoomed
                    ? 'w-[160%] max-w-none cursor-zoom-out'
                    : 'w-full cursor-zoom-in'
                }`}
                onClick={() => setZoomed(!zoomed)}
              />
            </div>
          </div>
        )}

        {!submission.previewImageUrl && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600">
            Catatan: File gambar hasil scan lembar jawab tersimpan pada perangkat yang digunakan saat memindai. Seluruh skor, transkrip AI, penyesuaian poin manual, dan ekspor Excel/PDF tetap tersedia penuh.
          </div>
        )}

        <div
          className={`${
            submission.previewImageUrl ? 'xl:col-span-7' : ''
          } space-y-4`}
        >
          {/* Filter Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-display font-semibold text-slate-900">
              Rincian Per Soal & Pengaturan Poin Manual
            </h3>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'multiple_choice', label: 'Pilihan Ganda' },
                  { id: 'matching', label: 'Menjodohkan' },
                  { id: 'essay', label: 'Essay' },
                  { id: 'needs_review', label: 'Perlu Tinjau' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    filter === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredAnswers.length === 0 && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Tidak ada butir soal pada kategori filter ini.
            </div>
          )}

          <div className="space-y-3">
            {filteredAnswers.map((ans) => {
              const examQuestion = exam.questions.find(
                (q) => q.id === ans.questionId
              );
              const letterButtons =
                ans.type === 'multiple_choice'
                  ? mcLetters
                  : ans.type === 'matching'
                    ? matchLetters
                    : [];

              return (
                <div
                  key={ans.questionId}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span className="font-mono font-semibold text-slate-900 tabular-nums">
                        {typeLabel(ans.type)} #{ans.number}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        Bobot {ans.maxScore} poin
                      </span>
                      {ans.aiConfidence === 'low' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Perlu Cek Pembacaan
                          </span>
                        </>
                      )}
                      {ans.isManuallyEdited && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-sky-700 font-medium">
                            <PencilLine className="w-3.5 h-3.5" />
                            Diedit Manual
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium ${
                          ans.isCorrect ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {ans.isCorrect ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Benar
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3.5 h-3.5" />
                            Salah / Kurang
                          </>
                        )}
                      </span>
                      <span className="font-mono text-sm font-bold tabular-nums text-slate-900">
                        {ans.score} / {ans.maxScore}
                      </span>
                    </div>
                  </div>

                  {ans.type === 'essay' && examQuestion && (
                    <div className="text-sm text-slate-800 font-medium">
                      {examQuestion.prompt}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                      <label className="block font-medium text-slate-500">
                        Jawaban Siswa Terbaca (Koreksi Jika AI Keliru)
                      </label>
                      {ans.type === 'essay' ? (
                        <textarea
                          rows={3}
                          value={ans.studentAnswer}
                          onChange={(e) =>
                            handleStudentAnswerEdit(
                              ans.questionId,
                              e.target.value
                            )
                          }
                          className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded p-2 focus:outline-none focus:border-sky-600"
                        />
                      ) : (
                        <div className="space-y-2">
                          <div className="flex flex-wrap gap-1">
                            {letterButtons.map((letter) => (
                              <button
                                key={letter}
                                type="button"
                                onClick={() =>
                                  handlePickLetterAnswer(ans.questionId, letter)
                                }
                                className={`w-7 h-7 text-xs font-mono font-semibold rounded border transition-colors ${
                                  ans.studentAnswer.trim().toUpperCase() ===
                                  letter
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                                }`}
                              >
                                {letter}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={ans.studentAnswer}
                            onChange={(e) =>
                              handleStudentAnswerEdit(
                                ans.questionId,
                                e.target.value
                              )
                            }
                            className="w-full font-mono text-xs text-slate-900 bg-white border border-slate-200 rounded px-2 py-1 focus:outline-none focus:border-sky-600"
                          />
                        </div>
                      )}
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1">
                      <div className="font-medium text-slate-500">
                        Kunci Jawaban Resmi
                      </div>
                      <p className="text-sm font-mono font-semibold text-slate-900 whitespace-pre-wrap">
                        {ans.correctAnswer}
                      </p>
                      {ans.type === 'essay' && examQuestion?.rubricNotes && (
                        <p className="text-[11px] text-slate-500 pt-1">
                          Rubrik: {examQuestion.rubricNotes}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 leading-relaxed">
                    <span className="font-medium text-slate-700">
                      Analisis AI:{' '}
                    </span>
                    {ans.aiReason}
                    <span className="text-slate-400 ml-2 font-mono tabular-nums">
                      (Skor awal AI: {ans.aiScore})
                    </span>
                  </div>

                  <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-slate-600">
                        Poin Manual:
                      </span>

                      {ans.type !== 'essay' ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              handleScoreChange(
                                ans.questionId,
                                ans.maxScore,
                                true
                              )
                            }
                            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                              ans.score === ans.maxScore
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            Benar ({ans.maxScore})
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleScoreChange(ans.questionId, 0, false)
                            }
                            className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap ${
                              ans.score === 0
                                ? 'bg-red-50 border-red-300 text-red-800'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            Salah (0)
                          </button>
                        </>
                      ) : (
                        <>
                          {[0, 0.5, 0.75, 1].map((ratio) => {
                            const presetVal = Number(
                              (ans.maxScore * ratio).toFixed(1)
                            );
                            return (
                              <button
                                key={ratio}
                                type="button"
                                onClick={() =>
                                  handleScoreChange(ans.questionId, presetVal)
                                }
                                className={`px-2 py-1 text-xs font-mono tabular-nums rounded border transition-colors whitespace-nowrap ${
                                  ans.score === presetVal
                                    ? 'bg-sky-50 border-sky-300 text-sky-800 font-semibold'
                                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {Math.round(ratio * 100)}%
                              </button>
                            );
                          })}
                        </>
                      )}

                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={ans.maxScore}
                          step={0.5}
                          value={ans.score}
                          onChange={(e) =>
                            handleScoreChange(
                              ans.questionId,
                              parseFloat(e.target.value) || 0
                            )
                          }
                          aria-label={`Skor manual ${typeLabel(ans.type)} nomor ${ans.number}`}
                          className="w-20 px-2 py-1 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded focus:outline-none focus:border-sky-600"
                        />
                        <span className="text-xs text-slate-400 font-mono">
                          / {ans.maxScore}
                        </span>
                      </div>

                      {ans.isManuallyEdited && (
                        <button
                          type="button"
                          onClick={() => handleResetToAi(ans.questionId)}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 whitespace-nowrap"
                          title="Kembalikan ke skor awal AI"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Reset AI
                        </button>
                      )}
                    </div>

                    <input
                      type="text"
                      value={ans.teacherNote}
                      onChange={(e) =>
                        handleNoteChange(ans.questionId, e.target.value)
                      }
                      placeholder="Catatan guru (opsional)..."
                      className="sm:w-60 px-2.5 py-1 text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded focus:outline-none focus:bg-white focus:border-sky-600"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
