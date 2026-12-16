import React, { useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Search,
  CheckCircle2,
  XCircle,
  PencilLine,
  Trash2,
  Eye,
  Download,
} from 'lucide-react';
import type { Exam, StudentSubmission } from '../types/exam';
import {
  exportExamResultsToExcel,
  exportExamResultsToPdf,
  exportSingleSubmissionToExcel,
  exportSingleSubmissionToPdf,
} from '../lib/exportUtils';
import { downloadDataUrl } from '../lib/imageEnhancer';
import { SubmissionReview } from './SubmissionReview';

interface GradebookAnalyticsProps {
  exams: Exam[];
  activeExam: Exam;
  onSelectExam: (examId: string) => void;
  submissions: StudentSubmission[];
  onUpdateSubmission: (updated: StudentSubmission) => Promise<void> | void;
  onDeleteSubmission: (submissionId: string) => Promise<void> | void;
  isSaving?: boolean;
}

type StudentFilter = 'all' | 'passed' | 'remedial' | 'edited';

export const GradebookAnalytics: React.FC<GradebookAnalyticsProps> = ({
  exams,
  activeExam,
  onSelectExam,
  submissions,
  onUpdateSubmission,
  onDeleteSubmission,
  isSaving = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StudentFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  React.useEffect(() => {
    setSelectedId(null);
  }, [activeExam.id]);

  const selectedSubmission =
    submissions.find((s) => s.id === selectedId) || null;

  const totalStudents = submissions.length;
  const avgPercentage =
    totalStudents > 0
      ? Number(
          (
            submissions.reduce((sum, s) => sum + s.percentage, 0) /
            totalStudents
          ).toFixed(1)
        )
      : 0;
  const passedCount = submissions.filter((s) => s.passed).length;
  const passRate =
    totalStudents > 0 ? Math.round((passedCount / totalStudents) * 100) : 0;
  const highestScore =
    totalStudents > 0
      ? Math.max(...submissions.map((s) => s.percentage))
      : 0;
  const lowestScore =
    totalStudents > 0
      ? Math.min(...submissions.map((s) => s.percentage))
      : 0;

  const calcSectionAvg = (type: 'multiple_choice' | 'matching' | 'essay') => {
    if (totalStudents === 0) return 0;
    let earned = 0;
    let possible = 0;
    for (const s of submissions) {
      if (type === 'multiple_choice') {
        earned += s.mcScore;
        possible += s.mcMaxScore;
      } else if (type === 'matching') {
        earned += s.matchingScore;
        possible += s.matchingMaxScore;
      } else {
        earned += s.essayScore;
        possible += s.essayMaxScore;
      }
    }
    return possible > 0 ? Math.round((earned / possible) * 100) : 0;
  };

  const mcAvgPct = calcSectionAvg('multiple_choice');
  const matchingAvgPct = calcSectionAvg('matching');
  const essayAvgPct = calcSectionAvg('essay');

  const questionStats = activeExam.questions.map((q) => {
    const related = submissions
      .map((s) => s.answers.find((a) => a.questionId === q.id))
      .filter((a): a is NonNullable<typeof a> => Boolean(a));

    const avgPct =
      related.length > 0
        ? Math.round(
            (related.reduce((sum, a) => sum + a.score / a.maxScore, 0) /
              related.length) *
              100
          )
        : 0;
    const correctCount = related.filter((a) => a.isCorrect).length;
    return {
      question: q,
      avgPct,
      correctCount,
      totalCount: related.length,
    };
  });

  const filteredSubmissions = submissions.filter((s) => {
    const matchesSearch =
      s.studentName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.studentIdNumber.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (statusFilter === 'passed') return s.passed;
    if (statusFilter === 'remedial') return !s.passed;
    if (statusFilter === 'edited') return s.manualOverrideCount > 0;
    return true;
  });

  if (selectedSubmission) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="text-xs font-medium text-sky-700 hover:text-sky-800"
          >
            &larr; Kembali ke Rekap & Ekspor Nilai
          </button>
        </div>
        <SubmissionReview
          exam={activeExam}
          submission={selectedSubmission}
          onUpdateSubmission={onUpdateSubmission}
          onClose={() => setSelectedId(null)}
          isSaving={isSaving}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Whole-Class Export Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-display font-semibold text-slate-900">
            Rekap Nilai & Ekspor Laporan
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Mapel: <strong className="text-slate-800">{activeExam.subject}</strong></span>
            <span aria-hidden="true">·</span>
            <span>Kelas {activeExam.gradeLevel} ({activeExam.className})</span>
            {activeExam.teacherName && (
              <>
                <span aria-hidden="true">·</span>
                <span>Pengampu: {activeExam.teacherName}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={activeExam.id}
            onChange={(e) => onSelectExam(e.target.value)}
            className="px-3 py-2 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600 max-w-[220px] truncate"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} — {ex.subject}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={submissions.length === 0}
            onClick={() => exportExamResultsToExcel(activeExam, submissions)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Ekspor Excel Keseluruhan
          </button>
          <button
            type="button"
            disabled={submissions.length === 0}
            onClick={() => exportExamResultsToPdf(activeExam, submissions)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            Ekspor PDF Keseluruhan
          </button>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Siswa Dikoreksi</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {totalStudents}
          </div>
          <div className="text-xs text-slate-500">
            {activeExam.subject} · Kelas {activeExam.gradeLevel}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Rata-rata Nilai Akhir</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {avgPercentage}%
          </div>
          <div className="text-xs text-slate-500">
            Target KKM {activeExam.passingScore}%
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Ketuntasan KKM</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-emerald-700">
            {passRate}%
          </div>
          <div className="text-xs text-slate-500">
            {passedCount} dari {totalStudents} siswa tuntas
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Tertinggi / Terendah</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {highestScore}%{' '}
            <span className="text-sm font-normal text-slate-400">
              / {lowestScore}%
            </span>
          </div>
          <div className="text-xs text-slate-500">Rentang nilai kelas</div>
        </div>
      </div>

      {totalStudents === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-2">
          <h3 className="text-base font-display font-semibold text-slate-900">
            Belum Ada Lembar Jawab yang Dipindai
          </h3>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Buka menu Scan Lembar Jawab di bilah kiri untuk memindai jawaban siswa, maka rekap nama mapel, nilai akhir, dan ekspor individual maupun keseluruhan akan tersedia di sini.
          </p>
        </div>
      ) : (
        <>
          {/* Section Mastery & Item Difficulty */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Penguasaan Per Bagian
              </h3>
              <div className="space-y-4">
                {[
                  { label: 'I. Pilihan Ganda', pct: mcAvgPct, color: 'bg-sky-600' },
                  { label: 'II. Menjodohkan', pct: matchingAvgPct, color: 'bg-indigo-600' },
                  { label: 'III. Essay / Uraian', pct: essayAvgPct, color: 'bg-emerald-600' },
                ].map((sec) => (
                  <div key={sec.label} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">
                        {sec.label}
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {sec.pct}%
                      </span>
                    </div>
                    <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${sec.color} rounded-full transition-all duration-300`}
                        style={{ width: `${sec.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Ketepatan Jawaban Per Nomor Soal
              </h3>
              <div className="grid grid-cols-3 sm:grid-cols-6 md:grid-cols-8 gap-2">
                {questionStats.map((st) => (
                  <div
                    key={st.question.id}
                    className="border border-slate-200 rounded-lg p-2 space-y-0.5 bg-slate-50/50"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {st.question.type === 'multiple_choice'
                          ? 'PG'
                          : st.question.type === 'matching'
                            ? 'JD'
                            : 'ES'}
                        .{st.question.number}
                      </span>
                    </div>
                    <div
                      className={`text-sm font-mono font-bold tabular-nums ${
                        st.avgPct >= 75
                          ? 'text-emerald-700'
                          : st.avgPct >= 50
                            ? 'text-amber-700'
                            : 'text-red-700'
                      }`}
                    >
                      {st.avgPct}%
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-slate-500">
                      {st.correctCount}/{st.totalCount} bnr
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Student Gradebook Table with Individual Exports */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama siswa..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
                />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'passed', label: 'Tuntas' },
                    { id: 'remedial', label: 'Remedial' },
                    { id: 'edited', label: 'Edit Manual' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === f.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Nama Siswa</th>
                    <th className="py-2.5 px-3">Mata Pelajaran</th>
                    <th className="py-2.5 px-3 text-right">PG Benar</th>
                    <th className="py-2.5 px-3 text-right">Menjodohkan</th>
                    <th className="py-2.5 px-3 text-right">Essay</th>
                    <th className="py-2.5 px-3 text-right">Nilai Akhir</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Ekspor Individual & Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredSubmissions.map((sub) => {
                    const mcTotal = sub.answers.filter(
                      (a) => a.type === 'multiple_choice'
                    ).length;
                    const mcCorrect = sub.answers.filter(
                      (a) => a.type === 'multiple_choice' && a.isCorrect
                    ).length;
                    const matchTotal = sub.answers.filter(
                      (a) => a.type === 'matching'
                    ).length;
                    const matchCorrect = sub.answers.filter(
                      (a) => a.type === 'matching' && a.isCorrect
                    ).length;

                    return (
                      <tr
                        key={sub.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">
                            {sub.studentName}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {sub.className}
                            {sub.manualOverrideCount > 0 && (
                              <span className="inline-flex items-center gap-1 text-sky-700 ml-2">
                                <PencilLine className="w-3 h-3" />
                                {sub.manualOverrideCount} edit
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs font-medium text-slate-700">
                          {activeExam.subject}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {mcCorrect}/{mcTotal}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {matchCorrect}/{matchTotal}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {sub.essayScore}/{sub.essayMaxScore}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                          {sub.percentage}%
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
                              sub.passed ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {sub.passed ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Tuntas
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5" />
                                Remedial
                              </>
                            )}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                exportSingleSubmissionToExcel(activeExam, sub)
                              }
                              className="px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded transition-colors whitespace-nowrap"
                              title="Ekspor Excel Individual Siswa"
                            >
                              Excel
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                exportSingleSubmissionToPdf(activeExam, sub)
                              }
                              className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded transition-colors whitespace-nowrap"
                              title="Ekspor PDF Individual Siswa"
                            >
                              PDF
                            </button>
                            {sub.previewImageUrl && (
                              <button
                                type="button"
                                onClick={() =>
                                  downloadDataUrl(
                                    sub.previewImageUrl!,
                                    `${sub.studentName.replace(/\s+/g, '_')}_Scan.jpg`
                                  )
                                }
                                className="p-1 text-slate-500 hover:text-sky-700 rounded transition-colors"
                                title="Unduh File Scan Tersimpan"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setSelectedId(sub.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 rounded transition-colors whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Detail
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSubmission(sub.id)}
                              className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                              title="Hapus hasil siswa"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
