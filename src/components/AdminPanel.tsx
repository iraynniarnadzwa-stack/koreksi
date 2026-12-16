import React, { useState } from 'react';
import {
  Users,
  BookOpen,
  ShieldCheck,
  Search,
  Eye,
  Trash2,
  FileSpreadsheet,
  FileText,
  ArrowUpRight,
  UserCheck,
  UserX,
  RefreshCw,
  Loader2,
  PencilLine,
  Check,
  X,
  UserPlus,
  KeyRound,
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type {
  Exam,
  StudentSubmission,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types/exam';
import {
  fetchExamSubmissionsApi,
  hydrateSubmissionsWithServerMedia,
} from '../lib/apiClient';
import { hydrateSubmissionsWithScanImages } from '../lib/storage';
import {
  exportAnswerKeyTemplateToExcel,
  exportExamResultsToExcel,
  exportExamResultsToPdf,
  exportSingleSubmissionToExcel,
  exportSingleSubmissionToPdf,
  parseAnswerKeyExcelFile,
  type ParsedExamKeyImport,
} from '../lib/exportUtils';
import { SubmissionReview } from './SubmissionReview';

interface AdminPanelProps {
  currentAdmin: UserProfile;
  users: UserProfile[];
  allExams: Exam[];
  isLoadingAdminData: boolean;
  onRefreshAdminData: () => Promise<void>;
  onCreateUser: (payload: {
    username: string;
    password: string;
    displayName: string;
    subjectSpecialty?: string;
    nip?: string;
    schoolName?: string;
    role: UserRole;
  }) => Promise<void>;
  onUpdateUserAccess: (
    targetUid: string,
    patch: Partial<
      Pick<
        UserProfile,
        'displayName' | 'subjectSpecialty' | 'role' | 'status'
      > & { newPassword?: string }
    >
  ) => Promise<void>;
  onDeleteUser: (targetUid: string) => Promise<void>;
  onOpenExamInWorkspace: (
    exam: Exam,
    tab: 'keys' | 'scan' | 'analytics'
  ) => Promise<void>;
  onSaveExamAdmin: (exam: Exam, isNew: boolean) => Promise<Exam>;
  onDeleteExamAdmin: (examId: string) => Promise<void>;
  onUpdateSubmissionAdmin: (updated: StudentSubmission) => Promise<void>;
  onDeleteSubmissionAdmin: (
    examId: string,
    submissionId: string
  ) => Promise<void>;
  isSaving?: boolean;
}

type AdminSectionTab = 'teachers' | 'exams';

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentAdmin,
  users,
  allExams,
  isLoadingAdminData,
  onRefreshAdminData,
  onCreateUser,
  onUpdateUserAccess,
  onDeleteUser,
  onOpenExamInWorkspace,
  onSaveExamAdmin,
  onDeleteExamAdmin,
  onUpdateSubmissionAdmin,
  onDeleteSubmissionAdmin,
  isSaving = false,
}) => {
  const [section, setSection] = useState<AdminSectionTab>('teachers');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [selectedTeacherUid, setSelectedTeacherUid] = useState<string>('all');
  const [examSearch, setExamSearch] = useState('');
  const [adminActionError, setAdminActionError] = useState('');
  const [adminNotice, setAdminNotice] = useState<{
    message: string;
    exam?: Exam;
  } | null>(null);

  // Excel Answer Key Template Upload state
  const excelInputRef = React.useRef<HTMLInputElement>(null);
  const [parsingExcel, setParsingExcel] = useState(false);
  const [pendingImport, setPendingImport] =
    useState<ParsedExamKeyImport | null>(null);
  const [importMode, setImportMode] = useState<'new' | 'replace'>('new');
  const [importOwnerUid, setImportOwnerUid] = useState<string>(
    currentAdmin.uid
  );
  const [importTargetExamId, setImportTargetExamId] = useState<string>(
    allExams[0]?.id || ''
  );
  const [savingImport, setSavingImport] = useState(false);

  // Add new teacher modal/drawer state
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newNip, setNewNip] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('teacher');
  const [creatingUser, setCreatingUser] = useState(false);

  // Inline teacher profile edit
  const [editingUid, setEditingUid] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editSubject, setEditSubject] = useState('');

  // Inline reset password
  const [resetPasswordUid, setResetPasswordUid] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');

  // Inline delete confirmations (no window.confirm)
  const [confirmDeleteUserUid, setConfirmDeleteUserUid] = useState<
    string | null
  >(null);
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(
    null
  );

  // Drill-down exam submissions viewer inside Admin Panel
  const [inspectedExam, setInspectedExam] = useState<Exam | null>(null);
  const [inspectedSubmissions, setInspectedSubmissions] = useState<
    StudentSubmission[]
  >([]);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [selectedSubmission, setSelectedSubmission] =
    useState<StudentSubmission | null>(null);

  const userByUid = new Map(users.map((u) => [u.uid, u]));

  const filteredUsers = users.filter((u) => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q) ||
      u.subjectSpecialty.toLowerCase().includes(q)
    );
  });

  const filteredExams = allExams.filter((ex) => {
    if (selectedTeacherUid !== 'all' && ex.ownerId !== selectedTeacherUid) {
      return false;
    }
    const q = examSearch.trim().toLowerCase();
    if (!q) return true;
    const owner = userByUid.get(ex.ownerId);
    return (
      ex.title.toLowerCase().includes(q) ||
      ex.subject.toLowerCase().includes(q) ||
      ex.className.toLowerCase().includes(q) ||
      (owner?.displayName || ex.teacherName).toLowerCase().includes(q)
    );
  });

  const handleInspectExamSubmissions = async (exam: Exam) => {
    setInspectedExam(exam);
    setSelectedSubmission(null);
    setLoadingSubmissions(true);
    try {
      const subs = await fetchExamSubmissionsApi(exam.id);
      const serverHydrated = await hydrateSubmissionsWithServerMedia(subs);
      const fullyHydrated = await hydrateSubmissionsWithScanImages(
        serverHydrated.map((s) => s)
      ).then((localHydrated) =>
        serverHydrated.map((srv, idx) =>
          srv.previewImageUrl ? srv : localHydrated[idx] || srv
        )
      );
      setInspectedSubmissions(fullyHydrated);
    } finally {
      setLoadingSubmissions(false);
    }
  };

  const handleAdminSubmissionUpdate = async (updated: StudentSubmission) => {
    await onUpdateSubmissionAdmin(updated);
    setInspectedSubmissions((prev) =>
      prev.map((s) => (s.id === updated.id ? updated : s))
    );
    if (selectedSubmission?.id === updated.id) {
      setSelectedSubmission(updated);
    }
  };

  const handleAdminSubmissionDelete = async (
    examId: string,
    submissionId: string
  ) => {
    await onDeleteSubmissionAdmin(examId, submissionId);
    setInspectedSubmissions((prev) =>
      prev.filter((s) => s.id !== submissionId)
    );
    if (selectedSubmission?.id === submissionId) {
      setSelectedSubmission(null);
    }
  };

  const handleCreateUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminActionError('');
    setCreatingUser(true);
    try {
      await onCreateUser({
        username: newUsername.trim(),
        password: newPassword,
        displayName: newDisplayName.trim() || newUsername.trim(),
        subjectSpecialty: newSubject.trim(),
        nip: newNip.trim(),
        schoolName: currentAdmin.schoolName || 'Madrasah Aliyah Negeri 1',
        role: newRole,
      });
      setShowAddUser(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewSubject('');
      setNewNip('');
      setNewPassword('');
      setNewRole('teacher');
    } catch (err: unknown) {
      setAdminActionError(
        err instanceof Error ? err.message : 'Gagal membuat akun pengguna baru.'
      );
    } finally {
      setCreatingUser(false);
    }
  };

  const handleExcelFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (excelInputRef.current) excelInputRef.current.value = '';
    if (!file) return;

    setAdminActionError('');
    setAdminNotice(null);
    setParsingExcel(true);
    try {
      const parsed = await parseAnswerKeyExcelFile(file);
      setPendingImport(parsed);
      setImportMode('new');

      // Smart-match teacher by name or subject if possible
      const tName = parsed.teacherName.toLowerCase();
      const subj = parsed.subject.toLowerCase();
      const matchedTeacher =
        users.find(
          (u) =>
            (tName && u.displayName.toLowerCase().includes(tName)) ||
            (tName && tName.includes(u.username.toLowerCase()))
        ) ||
        users.find(
          (u) =>
            subj &&
            u.subjectSpecialty &&
            u.subjectSpecialty.toLowerCase().includes(subj)
        );
      setImportOwnerUid(matchedTeacher?.uid || currentAdmin.uid);
      if (allExams.length > 0 && !importTargetExamId) {
        setImportTargetExamId(allExams[0].id);
      }
      setSection('exams');
    } catch (err: unknown) {
      setAdminActionError(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file Excel kunci jawaban.'
      );
    } finally {
      setParsingExcel(false);
    }
  };

  const handleConfirmExcelImport = async () => {
    if (!pendingImport) return;
    setAdminActionError('');
    setSavingImport(true);
    try {
      if (importMode === 'replace') {
        const targetExam = allExams.find((ex) => ex.id === importTargetExamId);
        if (!targetExam) {
          throw new Error('Pilih paket ujian tujuan yang akan diperbarui.');
        }
        const updated = await onSaveExamAdmin(
          {
            ...targetExam,
            title: pendingImport.title,
            subject: pendingImport.subject,
            teacherName: pendingImport.teacherName || targetExam.teacherName,
            gradeLevel: pendingImport.gradeLevel,
            className: pendingImport.className,
            schoolName: pendingImport.schoolName || targetExam.schoolName,
            passingScore: pendingImport.passingScore,
            mcOptionsCount: pendingImport.mcOptionsCount,
            matchingOptionsCount: pendingImport.matchingOptionsCount,
            questions: pendingImport.questions,
          },
          false
        );
        setAdminNotice({
          message: `Kunci jawaban "${updated.subject} — ${updated.title}" (${updated.questions.length} soal) berhasil diperbarui dari Excel.`,
          exam: updated,
        });
      } else {
        const assignedOwner = users.find((u) => u.uid === importOwnerUid);
        const created = await onSaveExamAdmin(
          {
            id: `exam_xlsx_${Date.now()}`,
            ownerId: assignedOwner?.uid || currentAdmin.uid,
            title: pendingImport.title,
            subject: pendingImport.subject,
            teacherName:
              pendingImport.teacherName ||
              assignedOwner?.displayName ||
              currentAdmin.displayName,
            gradeLevel: pendingImport.gradeLevel,
            className: pendingImport.className,
            schoolName:
              pendingImport.schoolName ||
              assignedOwner?.schoolName ||
              currentAdmin.schoolName,
            passingScore: pendingImport.passingScore,
            mcOptionsCount: pendingImport.mcOptionsCount,
            matchingOptionsCount: pendingImport.matchingOptionsCount,
            questions: pendingImport.questions,
          },
          true
        );
        setAdminNotice({
          message: `Paket ujian "${created.subject} — ${created.title}" (${created.questions.length} soal) berhasil diunggah ke aplikasi.`,
          exam: created,
        });
      }
      setPendingImport(null);
      setSection('exams');
    } catch (err: unknown) {
      setAdminActionError(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan kunci jawaban dari Excel.'
      );
    } finally {
      setSavingImport(false);
    }
  };

  const activeTeachersCount = users.filter((u) => u.status === 'active').length;
  const suspendedCount = users.filter((u) => u.status === 'suspended').length;
  const adminCount = users.filter((u) => u.role === 'admin').length;

  // Drill-down: single student review inside Admin
  if (inspectedExam && selectedSubmission) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedSubmission(null)}
            className="text-xs font-medium text-sky-700 hover:text-sky-800"
          >
            &larr; Kembali ke Daftar Nilai ({inspectedExam.subject})
          </button>
        </div>
        <SubmissionReview
          exam={inspectedExam}
          submission={selectedSubmission}
          onUpdateSubmission={handleAdminSubmissionUpdate}
          onClose={() => setSelectedSubmission(null)}
          isSaving={isSaving}
        />
      </div>
    );
  }

  // Drill-down: submissions table for an inspected teacher exam
  if (inspectedExam) {
    const owner = userByUid.get(inspectedExam.ownerId);
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setInspectedExam(null)}
            className="text-xs font-medium text-sky-700 hover:text-sky-800"
          >
            &larr; Kembali ke Panel Admin
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-sky-700">
              Supervisi Admin · Guru:{' '}
              {owner?.displayName || inspectedExam.teacherName || 'Guru'}
              {owner?.username ? ` (@${owner.username})` : ''}
            </div>
            <h2 className="text-lg font-display font-semibold text-slate-900">
              {inspectedExam.title} — {inspectedExam.subject}
            </h2>
            <div className="text-xs text-slate-500">
              Kelas {inspectedExam.gradeLevel} ({inspectedExam.className}) · KKM{' '}
              {inspectedExam.passingScore}% · {inspectedSubmissions.length}{' '}
              siswa dikoreksi
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={inspectedSubmissions.length === 0}
              onClick={() =>
                exportExamResultsToExcel(inspectedExam, inspectedSubmissions)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Ekspor Excel
            </button>
            <button
              type="button"
              disabled={inspectedSubmissions.length === 0}
              onClick={() =>
                exportExamResultsToPdf(inspectedExam, inspectedSubmissions)
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              Ekspor PDF
            </button>
            <button
              type="button"
              onClick={() => onOpenExamInWorkspace(inspectedExam, 'keys')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
            >
              Buka Paket di Editor
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {loadingSubmissions ? (
            <div className="p-10 text-center text-sm text-slate-500 inline-flex items-center justify-center gap-2 w-full">
              <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
              Memuat hasil koreksi siswa...
            </div>
          ) : inspectedSubmissions.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Guru belum memindai lembar jawab siswa pada paket ujian ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Nama Siswa</th>
                    <th className="py-2.5 px-3">Kelas</th>
                    <th className="py-2.5 px-3 text-right">Total Poin</th>
                    <th className="py-2.5 px-3 text-right">Nilai Akhir</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-4 text-right">Aksi Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {inspectedSubmissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-medium text-slate-900">
                        {sub.studentName}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {sub.className}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                        {sub.totalScore}/{sub.maxTotalScore}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-slate-900">
                        {sub.percentage}%
                      </td>
                      <td className="py-2.5 px-3 text-xs font-medium">
                        <span
                          className={
                            sub.passed ? 'text-emerald-700' : 'text-red-700'
                          }
                        >
                          {sub.passed ? 'Tuntas' : 'Remedial'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              exportSingleSubmissionToExcel(inspectedExam, sub)
                            }
                            className="px-2 py-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded whitespace-nowrap"
                          >
                            Excel
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              exportSingleSubmissionToPdf(inspectedExam, sub)
                            }
                            className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded whitespace-nowrap"
                          >
                            PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedSubmission(sub)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 rounded whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Detail
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleAdminSubmissionDelete(inspectedExam.id, sub.id)
                            }
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                            title="Hapus data nilai siswa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700">
            <ShieldCheck className="w-4 h-4" />
            Panel Kendali Admin · {currentAdmin.displayName}
          </div>
          <h2 className="text-lg font-display font-semibold text-slate-900">
            Manajemen Guru Mapel & Akses Keseluruhan Ujian
          </h2>
          <p className="text-xs text-slate-500">
            Buat dan kelola akun guru mapel, atur password, serta buka paket soal maupun nilai siswa milik seluruh guru.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={handleExcelFileSelected}
          />
          <button
            type="button"
            onClick={() => exportAnswerKeyTemplateToExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Unduh Template Kunci (.xlsx)
          </button>

          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            disabled={parsingExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-900 bg-amber-50 border border-amber-300 hover:bg-amber-100 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
          >
            {parsingExcel ? (
              <Loader2 className="w-4 h-4 animate-spin text-amber-700" />
            ) : (
              <Upload className="w-4 h-4 text-amber-700" />
            )}
            {parsingExcel ? 'Membaca Excel...' : 'Upload Kunci Excel'}
          </button>

          <button
            type="button"
            onClick={() => {
              setSection('teachers');
              setShowAddUser((v) => !v);
              setAdminActionError('');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            Tambah Akun Guru
          </button>

          <button
            type="button"
            onClick={onRefreshAdminData}
            disabled={isLoadingAdminData}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                isLoadingAdminData ? 'animate-spin text-sky-600' : ''
              }`}
            />
            Muat Ulang
          </button>
        </div>
      </div>

      {adminActionError && (
        <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between">
          <span>{adminActionError}</span>
          <button
            type="button"
            onClick={() => setAdminActionError('')}
            className="text-red-500 hover:text-red-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {adminNotice && (
        <div className="p-3.5 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{adminNotice.message}</span>
          </div>
          <div className="flex items-center gap-2">
            {adminNotice.exam && (
              <button
                type="button"
                onClick={() => onOpenExamInWorkspace(adminNotice.exam!, 'keys')}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-800 bg-white border border-emerald-300 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
              >
                Buka di Editor
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setAdminNotice(null)}
              className="text-emerald-700 hover:text-emerald-900"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Excel Answer Key Upload Preview & Assignment Card */}
      {pendingImport && (
        <div className="bg-white border border-amber-300 rounded-xl p-5 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-800">
                Pratinjau Impor Kunci Jawaban Excel
              </div>
              <h3 className="text-base font-display font-semibold text-slate-900">
                {pendingImport.title} — {pendingImport.subject}
              </h3>
              <div className="text-xs text-slate-600">
                Kelas {pendingImport.gradeLevel} ({pendingImport.className}) · KKM{' '}
                {pendingImport.passingScore}% · Total{' '}
                <strong className="font-mono">{pendingImport.questions.length}</strong>{' '}
                soal (
                {
                  pendingImport.questions.filter(
                    (q) => q.type === 'multiple_choice'
                  ).length
                }{' '}
                PG,{' '}
                {
                  pendingImport.questions.filter((q) => q.type === 'matching')
                    .length
                }{' '}
                Menjodohkan,{' '}
                {pendingImport.questions.filter((q) => q.type === 'essay').length}{' '}
                Essay · Maks{' '}
                {pendingImport.questions.reduce((s, q) => s + q.maxScore, 0)}{' '}
                poin)
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPendingImport(null)}
              className="p-1 text-slate-400 hover:text-slate-700"
              title="Batalkan impor"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {pendingImport.warnings.length > 0 && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
              <div className="inline-flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                Catatan Penyesuaian Otomatis:
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {pendingImport.warnings.slice(0, 6).map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tujuan Penyimpanan
              </label>
              <select
                value={importMode}
                onChange={(e) =>
                  setImportMode(e.target.value as 'new' | 'replace')
                }
                className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
              >
                <option value="new">Buat Sebagai Paket Ujian Baru</option>
                {allExams.length > 0 && (
                  <option value="replace">
                    Perbarui / Timpa Paket Ujian yang Ada
                  </option>
                )}
              </select>
            </div>

            {importMode === 'new' ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tetapkan ke Akun Guru Pemilik
                </label>
                <select
                  value={importOwnerUid}
                  onChange={(e) => setImportOwnerUid(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                >
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} (
                      {u.subjectSpecialty || `@${u.username}`})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Pilih Paket Ujian yang Akan Diperbarui
                </label>
                <select
                  value={importTargetExamId}
                  onChange={(e) => setImportTargetExamId(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
                >
                  {allExams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.subject} — {ex.title} (Kelas {ex.gradeLevel})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
                <tr>
                  <th className="py-2 px-3 w-14">No.</th>
                  <th className="py-2 px-3 w-28">Jenis</th>
                  <th className="py-2 px-3">Kunci Jawaban</th>
                  <th className="py-2 px-3 text-right w-20">Bobot</th>
                  <th className="py-2 px-3">Soal / Rubrik</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pendingImport.questions.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="py-1.5 px-3 font-mono font-semibold text-slate-700">
                      {q.number}
                    </td>
                    <td className="py-1.5 px-3 text-slate-700">
                      {q.type === 'multiple_choice'
                        ? 'Pilihan Ganda'
                        : q.type === 'matching'
                          ? 'Menjodohkan'
                          : 'Essay'}
                    </td>
                    <td className="py-1.5 px-3 font-mono font-semibold text-slate-900">
                      {q.correctAnswer}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {q.maxScore}
                    </td>
                    <td className="py-1.5 px-3 text-slate-600 truncate max-w-xs">
                      {q.rubricNotes ? `${q.prompt} (${q.rubricNotes})` : q.prompt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPendingImport(null)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={savingImport}
              onClick={handleConfirmExcelImport}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
            >
              {savingImport ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {savingImport
                ? 'Menyimpan...'
                : 'Simpan & Terapkan ke Aplikasi'}
            </button>
          </div>
        </div>
      )}

      {/* Create New User Card */}
      {showAddUser && (
        <form
          onSubmit={handleCreateUserSubmit}
          className="bg-white border border-sky-200 rounded-xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-900">
                Tambah Akun Guru Mapel / Admin Baru
              </h3>
              <p className="text-xs text-slate-500">
                Buat username & password agar guru dapat langsung masuk dan mengelola mapelnya.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddUser(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Username Login
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Lengkap & Gelar
              </label>
              <input
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Contoh: Bpk. Budi Santoso, S.Pd."
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Mata Pelajaran Diampu
              </label>
              <input
                type="text"
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                placeholder="Contoh: Matematika Wajib"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                NIP / Kode Guru (Opsional)
              </label>
              <input
                type="text"
                value={newNip}
                onChange={(e) => setNewNip(e.target.value)}
                placeholder="1985..."
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password Awal (Min. 6 karakter)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan password awal"
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Peran Akses
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              >
                <option value="teacher">Guru Mapel</option>
                <option value="admin">Admin Sekolah</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddUser(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creatingUser}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg"
            >
              {creatingUser && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Simpan Akun Baru
            </button>
          </div>
        </form>
      )}

      {/* 4-Column School KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Total Akun Terdaftar</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {users.length}
          </div>
          <div className="text-xs text-slate-500">
            {activeTeachersCount} aktif · {suspendedCount} nonaktif
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Guru Mapel & Admin</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {users.length - adminCount}
            <span className="text-sm font-normal text-slate-400">
              {' '}
              guru · {adminCount} admin
            </span>
          </div>
          <div className="text-xs text-slate-500">Hak akses terverifikasi</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Paket Ujian Semua Guru</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-sky-700">
            {allExams.length}
          </div>
          <div className="text-xs text-slate-500">Lintas mata pelajaran</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
          <div className="text-xs text-slate-500">Cakupan Mata Pelajaran</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
            {new Set(allExams.map((e) => e.subject.trim().toLowerCase())).size}
          </div>
          <div className="text-xs text-slate-500">Mapel aktif di sistem</div>
        </div>
      </div>

      {/* Section Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setSection('teachers')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
            section === 'teachers'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <Users className="w-4 h-4" />
          Daftar User Guru ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('exams')}
          className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap ${
            section === 'exams'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          Semua Paket Ujian & Nilai Guru ({allExams.length})
        </button>
      </div>

      {section === 'teachers' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={teacherSearch}
                onChange={(e) => setTeacherSearch(e.target.value)}
                placeholder="Cari nama guru, username, atau mapel..."
                className="w-full pl-9 pr-3 py-1.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>
            <div className="text-xs text-slate-500">
              Klik "Lihat Ujian" untuk mengakses seluruh paket & nilai siswa milik guru tersebut.
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Nama & Username Guru</th>
                  <th className="py-2.5 px-3">Mata Pelajaran</th>
                  <th className="py-2.5 px-3 text-right">Paket Ujian</th>
                  <th className="py-2.5 px-3">Peran</th>
                  <th className="py-2.5 px-3">Status Akses</th>
                  <th className="py-2.5 px-4 text-right">Aksi Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredUsers.map((u) => {
                  const examCount = allExams.filter(
                    (ex) => ex.ownerId === u.uid
                  ).length;
                  const isPrimaryAdmin = u.uid === 'admin_primary';
                  const isEditing = editingUid === u.uid;
                  const isResettingPw = resetPasswordUid === u.uid;

                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          />
                        ) : (
                          <>
                            <div className="font-medium text-slate-900">
                              {u.displayName}
                              {u.uid === currentAdmin.uid && (
                                <span className="text-xs text-sky-700 font-normal ml-1.5">
                                  (Anda)
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500">
                              Username:{' '}
                              <span className="font-mono text-slate-700">
                                {u.username}
                              </span>
                              {u.nip ? ` · NIP ${u.nip}` : ''}
                            </div>
                          </>
                        )}
                      </td>

                      <td className="py-3 px-3 text-xs text-slate-700">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editSubject}
                            onChange={(e) => setEditSubject(e.target.value)}
                            placeholder="Mata pelajaran"
                            className="w-full px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                          />
                        ) : (
                          u.subjectSpecialty || '-'
                        )}
                      </td>

                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums font-semibold text-slate-800">
                        {examCount} paket
                      </td>

                      <td className="py-3 px-3">
                        <select
                          value={u.role}
                          disabled={isPrimaryAdmin || isSaving}
                          onChange={(e) =>
                            onUpdateUserAccess(u.uid, {
                              role: e.target.value as UserRole,
                            })
                          }
                          className="px-2.5 py-1 text-xs font-medium bg-white border border-slate-200 rounded-md disabled:bg-slate-100 disabled:text-slate-500"
                        >
                          <option value="teacher">Guru Mapel</option>
                          <option value="admin">Admin</option>
                        </select>
                      </td>

                      <td className="py-3 px-3">
                        {u.status === 'active' ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <UserCheck className="w-3.5 h-3.5" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                            <UserX className="w-3.5 h-3.5" />
                            Nonaktif
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={async () => {
                                  await onUpdateUserAccess(u.uid, {
                                    displayName: editName.trim() || u.displayName,
                                    subjectSpecialty: editSubject.trim(),
                                  });
                                  setEditingUid(null);
                                }}
                                className="p-1.5 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
                                title="Simpan perubahan profil"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUid(null)}
                                className="p-1.5 text-slate-500 bg-slate-100 rounded hover:bg-slate-200"
                                title="Batal edit"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingUid(u.uid);
                                setEditName(u.displayName);
                                setEditSubject(u.subjectSpecialty);
                              }}
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100"
                              title="Edit nama / mapel guru"
                            >
                              <PencilLine className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {isResettingPw ? (
                            <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5">
                              <input
                                type="password"
                                minLength={6}
                                value={resetPasswordValue}
                                onChange={(e) =>
                                  setResetPasswordValue(e.target.value)
                                }
                                placeholder="Pass baru (6+)"
                                className="w-28 px-1.5 py-0.5 text-[11px] bg-white border border-slate-200 rounded"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  setAdminActionError('');
                                  try {
                                    await onUpdateUserAccess(u.uid, {
                                      newPassword: resetPasswordValue,
                                    });
                                    setResetPasswordUid(null);
                                    setResetPasswordValue('');
                                  } catch (err: unknown) {
                                    setAdminActionError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Gagal mereset password.'
                                    );
                                  }
                                }}
                                className="px-2 py-0.5 text-[11px] font-medium bg-sky-600 text-white rounded"
                              >
                                Simpan
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPasswordUid(null);
                                  setResetPasswordValue('');
                                }}
                                className="text-slate-400 hover:text-slate-700"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setResetPasswordUid(u.uid);
                                setResetPasswordValue('');
                              }}
                              className="p-1.5 text-slate-500 hover:text-sky-700 rounded hover:bg-slate-100"
                              title="Reset password akun ini"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {!isPrimaryAdmin && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateUserAccess(u.uid, {
                                  status: (u.status === 'active'
                                    ? 'suspended'
                                    : 'active') as UserStatus,
                                })
                              }
                              className={`px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap ${
                                u.status === 'active'
                                  ? 'text-red-700 bg-red-50 border-red-200 hover:bg-red-100'
                                  : 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                              }`}
                            >
                              {u.status === 'active'
                                ? 'Nonaktifkan'
                                : 'Aktifkan'}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTeacherUid(u.uid);
                              setSection('exams');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded transition-colors whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lihat Ujian ({examCount})
                          </button>

                          {!isPrimaryAdmin && u.uid !== currentAdmin.uid && (
                            confirmDeleteUserUid === u.uid ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteUser(u.uid);
                                    setConfirmDeleteUserUid(null);
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded"
                                >
                                  Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteUserUid(null)}
                                  className="px-1.5 py-1 text-[11px] text-slate-600"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteUserUid(u.uid)}
                                className="p-1 text-slate-400 hover:text-red-600 rounded"
                                title="Hapus akun guru"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={selectedTeacherUid}
                onChange={(e) => setSelectedTeacherUid(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600"
              >
                <option value="all">
                  Semua Guru Mapel ({allExams.length} paket)
                </option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} ({u.subjectSpecialty || u.username})
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={examSearch}
                  onChange={(e) => setExamSearch(e.target.value)}
                  placeholder="Cari mapel / judul ujian..."
                  className="pl-8 pr-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600 w-56"
                />
              </div>
            </div>

            <div className="text-xs text-slate-500">
              Menampilkan {filteredExams.length} paket ujian
            </div>
          </div>

          {filteredExams.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Tidak ada paket ujian untuk filter guru yang dipilih.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Judul & Mata Pelajaran</th>
                    <th className="py-2.5 px-3">Pemilik (Guru)</th>
                    <th className="py-2.5 px-3">Kelas</th>
                    <th className="py-2.5 px-3 text-right">Butir Soal</th>
                    <th className="py-2.5 px-3 text-right">KKM</th>
                    <th className="py-2.5 px-4 text-right">Akses Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredExams.map((ex) => {
                    const owner = userByUid.get(ex.ownerId);
                    return (
                      <tr key={ex.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">
                            {ex.title}
                          </div>
                          <div className="text-xs text-sky-700 font-medium">
                            Mapel: {ex.subject}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-xs font-medium text-slate-900">
                            {owner?.displayName || ex.teacherName || 'Guru'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            @{owner?.username || ex.ownerId}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700">
                          Kelas {ex.gradeLevel} ({ex.className})
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {ex.questions.length} soal
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-700">
                          {ex.passingScore}%
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => exportAnswerKeyTemplateToExcel(ex)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded transition-colors whitespace-nowrap"
                              title="Ekspor kunci jawaban paket ini ke format template Excel"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              Ekspor Kunci
                            </button>
                            <button
                              type="button"
                              onClick={() => handleInspectExamSubmissions(ex)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded transition-colors whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Nilai Siswa
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenExamInWorkspace(ex, 'keys')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded transition-colors whitespace-nowrap"
                            >
                              Buka Editor
                              <ArrowUpRight className="w-3 h-3" />
                            </button>
                            {confirmDeleteExamId === ex.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await onDeleteExamAdmin(ex.id);
                                    setConfirmDeleteExamId(null);
                                  }}
                                  className="px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded whitespace-nowrap"
                                >
                                  Yakin Hapus
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteExamId(null)}
                                  className="px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteExamId(ex.id)}
                                className="p-1 text-slate-400 hover:text-red-600 rounded"
                                title="Hapus paket ujian ini"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
