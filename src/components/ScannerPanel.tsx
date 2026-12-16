import React, { useRef, useState } from 'react';
import {
  Camera,
  Upload,
  ScanLine,
  Loader2,
  FileImage,
  X,
  AlertTriangle,
  Sparkles,
  Settings2,
  RotateCw,
} from 'lucide-react';
import type { Exam, GradedAnswer, StudentSubmission } from '../types/exam';
import { recalculateSubmissionTotals } from '../lib/scoring';
import { gradeAnswerSheetApi } from '../lib/apiClient';
import {
  ATTACHED_LJK_SAMPLE_PATH,
  generateSampleLjkSheetDataUrl,
} from '../lib/sampleData';
import { enhanceScannedDocument } from '../lib/imageEnhancer';
import { SubmissionReview } from './SubmissionReview';

interface ScannerPanelProps {
  exams: Exam[];
  activeExam: Exam;
  onSelectExam: (examId: string) => void;
  onGoToSetup: () => void;
  onSubmissionCreated: (submission: StudentSubmission) => Promise<void> | void;
  onSubmissionUpdated: (submission: StudentSubmission) => Promise<void> | void;
  currentSubmission: StudentSubmission | null;
  onSelectCurrentSubmission: (sub: StudentSubmission | null) => void;
  isSaving?: boolean;
}

export const ScannerPanel: React.FC<ScannerPanelProps> = ({
  exams,
  activeExam,
  onSelectExam,
  onGoToSetup,
  onSubmissionCreated,
  onSubmissionUpdated,
  currentSubmission,
  onSelectCurrentSubmission,
  isSaving = false,
}) => {
  const [rawImageUrl, setRawImageUrl] = useState<string>('');
  const [previewOriginalUrl, setPreviewOriginalUrl] = useState<string>('');
  const [rotationDeg, setRotationDeg] = useState<number>(0);

  const [studentNameInput, setStudentNameInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const mcCount = activeExam.questions.filter(
    (q) => q.type === 'multiple_choice'
  ).length;
  const matchCount = activeExam.questions.filter(
    (q) => q.type === 'matching'
  ).length;
  const essayCount = activeExam.questions.filter(
    (q) => q.type === 'essay'
  ).length;

  const syncedClassDisplay = `Kelas ${activeExam.gradeLevel} — ${activeExam.className}`;

  React.useEffect(() => {
    if (!rawImageUrl) {
      setPreviewOriginalUrl('');
      return;
    }
    if (rotationDeg === 0) {
      setPreviewOriginalUrl(rawImageUrl);
      return;
    }
    let cancelled = false;
    enhanceScannedDocument(rawImageUrl, 'original', rotationDeg)
      .then((resultUrl) => {
        if (!cancelled) setPreviewOriginalUrl(resultUrl);
      })
      .catch(() => {
        if (!cancelled) setPreviewOriginalUrl(rawImageUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [rawImageUrl, rotationDeg]);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  React.useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const openCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1920 } },
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraError(
        'Tidak dapat mengakses kamera. Pastikan izin kamera aktif atau unggah foto lembar jawab.'
      );
    }
  };

  const capturePhoto = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
    setRotationDeg(0);
    setRawImageUrl(dataUrl);
    setScanError('');
    stopCamera();
  };

  const handleFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setScanError('Mohon unggah file gambar (JPG, PNG, atau WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setRotationDeg(0);
      setRawImageUrl(String(reader.result));
      setScanError('');
    };
    reader.readAsDataURL(file);
  };

  const loadSampleSheet = (variant: 'high' | 'review') => {
    const dataUrl = generateSampleLjkSheetDataUrl(activeExam, variant);
    setRotationDeg(0);
    setRawImageUrl(dataUrl);
    setScanError('');
    setStudentNameInput('');
  };

  const loadAttachedLjkSample = async () => {
    setScanError('');
    try {
      const res = await fetch(ATTACHED_LJK_SAMPLE_PATH);
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      setRotationDeg(0);
      setRawImageUrl(dataUrl);
    } catch {
      setScanError('Gagal memuat contoh lembar jawab LJK.');
    }
  };

  const activePreviewUrl = previewOriginalUrl || rawImageUrl;

  const handleScanAndGrade = async () => {
    if (!rawImageUrl) {
      setScanError('Silakan unggah atau ambil foto lembar jawab terlebih dahulu.');
      return;
    }
    setIsScanning(true);
    setScanError('');

    try {
      const [enhancedUrl, originalUrl] = await Promise.all([
        enhanceScannedDocument(rawImageUrl, 'magic', rotationDeg).catch(
          () => activePreviewUrl
        ),
        enhanceScannedDocument(rawImageUrl, 'original', rotationDeg).catch(
          () => activePreviewUrl
        ),
      ]);

      const data = await gradeAnswerSheetApi({
        imageBase64: enhancedUrl,
        mimeType: 'image/jpeg',
        exam: {
          id: activeExam.id,
          title: activeExam.title,
          subject: activeExam.subject,
          teacherName: activeExam.teacherName,
          gradeLevel: activeExam.gradeLevel,
          className: activeExam.className,
          passingScore: activeExam.passingScore,
          mcOptionsCount: activeExam.mcOptionsCount,
          matchingOptionsCount: activeExam.matchingOptionsCount,
          questions: activeExam.questions,
        },
        studentHint: {
          name: studentNameInput.trim() || undefined,
          className: syncedClassDisplay,
        },
      });

      const gradedAnswers = data.answers as GradedAnswer[];
      const totals = recalculateSubmissionTotals(
        gradedAnswers,
        activeExam.passingScore
      );

      const newSubmission: StudentSubmission = {
        id: `sub_${Date.now()}`,
        ownerId: activeExam.ownerId,
        examId: activeExam.id,
        studentName:
          studentNameInput.trim() || data.studentName || 'Siswa Tanpa Nama',
        studentIdNumber: data.studentIdNumber || '',
        className: syncedClassDisplay,
        status: 'graded',
        aiSummary: data.aiSummary || 'Koreksi selesai.',
        ...totals,
        answers: gradedAnswers,
        scanVariant: 'enhanced',
        enhancedImageUrl: enhancedUrl,
        originalImageUrl: originalUrl,
        previewImageUrl: enhancedUrl,
      };

      await onSubmissionCreated(newSubmission);
      onSelectCurrentSubmission(newSubmission);
      requestAnimationFrame(() => {
        resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch (err: unknown) {
      setScanError(
        err instanceof Error ? err.message : 'Gagal menghubungi layanan AI.'
      );
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Scanner Input Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="space-y-1">
            <h2 className="text-lg font-display font-semibold text-slate-900">
              Scan Lembar Jawab Siswa
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>Paket: {activeExam.title}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {mcCount} PG ({activeExam.mcOptionsCount === 4 ? 'A-D' : 'A-E'}) ·{' '}
                {matchCount} Menjodohkan · {essayCount} Essay
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={activeExam.id}
              onChange={(e) => onSelectExam(e.target.value)}
              className="px-3 py-2 text-sm font-medium text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-sky-600 max-w-xs truncate"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} — {ex.subject}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onGoToSetup}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <Settings2 className="w-3.5 h-3.5 text-slate-500" />
              Ubah Kunci & Bobot
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Upload / Dropzone / CamScanner Enhanced Preview */}
          <div className="lg:col-span-7 flex flex-col space-y-3">
            {cameraOpen ? (
              <div className="relative bg-slate-900 rounded-xl overflow-hidden border border-slate-300 flex-1 min-h-[340px] flex flex-col items-center justify-center">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  className="w-full max-h-[380px] object-contain"
                />
                <div className="flex items-center gap-3 p-3 bg-slate-900/90 w-full justify-center">
                  <button
                    type="button"
                    onClick={capturePhoto}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    Ambil Foto
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    Batal
                  </button>
                </div>
              </div>
            ) : rawImageUrl ? (
              <div className="relative bg-slate-100 border border-slate-200 rounded-xl p-3 flex-1 flex flex-col items-center justify-center min-h-[340px]">
                <div className="absolute top-3 right-3 flex items-center gap-1.5 z-10">
                  <button
                    type="button"
                    onClick={() => setRotationDeg((r) => (r + 90) % 360)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white/95 hover:bg-white text-slate-700 border border-slate-200 rounded-lg shadow-sm text-xs font-medium transition-colors"
                    title="Putar posisi gambar 90°"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Putar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRawImageUrl('');
                      setPreviewOriginalUrl('');
                    }}
                    className="p-1.5 bg-white/95 hover:bg-white text-slate-700 border border-slate-200 rounded-lg shadow-sm transition-colors"
                    title="Hapus gambar"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <img
                  src={activePreviewUrl}
                  alt="Pratinjau lembar jawab yang akan dipindai"
                  referrerPolicy="no-referrer"
                  className="max-h-[380px] w-auto object-contain rounded border border-slate-200 bg-white"
                />
              </div>
            ) : (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleFile(dropped);
                }}
                className={`flex-1 min-h-[340px] border-2 border-dashed rounded-xl p-6 flex flex-col items-center justify-center text-center transition-colors ${
                  isDragging
                    ? 'border-sky-500 bg-sky-50/60'
                    : 'border-slate-300 bg-slate-50/70 hover:bg-slate-50'
                }`}
              >
                <div className="w-11 h-11 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-600 mb-3">
                  <FileImage className="w-5 h-5" />
                </div>
                <p className="text-sm font-medium text-slate-900">
                  Seret dan letakkan foto lembar jawab LJK di sini
                </p>
                <p className="text-xs text-slate-500 mt-1 max-w-md">
                  Setelah dipindai, Anda dapat memilih untuk menyimpan model hasil perbaikan otomatis ala pemindai dokumen atau tetap memakai dokumen asli.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-2.5 mt-5">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFile(f);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" />
                    Pilih File Gambar
                  </button>
                  <button
                    type="button"
                    onClick={openCamera}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4 text-slate-500" />
                    Scan via Kamera
                  </button>
                </div>
              </div>
            )}

            {cameraError && (
              <div className="mt-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cameraError}
              </div>
            )}
          </div>

          {/* Right Identity Form (Nama + Synced Mapel & Synced Kelas) */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="text-xs font-medium text-slate-700">
                Identitas Lembar Jawab Siswa
              </div>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Siswa
                  </label>
                  <input
                    type="text"
                    value={studentNameInput}
                    onChange={(e) => setStudentNameInput(e.target.value)}
                    placeholder="Isi nama siswa (atau kosongkan untuk dibaca AI)"
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-sky-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Nama Mata Pelajaran (Tersinkronisasi Template)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={activeExam.subject}
                    className="w-full px-3 py-2 text-sm font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg cursor-default"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Kelas (Tersinkronisasi Template)
                  </label>
                  <input
                    type="text"
                    readOnly
                    value={syncedClassDisplay}
                    className="w-full px-3 py-2 text-sm font-medium text-slate-800 bg-slate-100 border border-slate-200 rounded-lg cursor-default"
                  />
                </div>
              </div>

              {/* Sample Sheet Quick Test */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-600" />
                  Uji Cepat dengan Contoh Lembar Jawab:
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={loadAttachedLjkSample}
                    className="px-3 py-1.5 text-xs font-medium text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Contoh LJK Terlampir
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSampleSheet('high')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Simulasi LJK 1 (Rania)
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSampleSheet('review')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Simulasi LJK 2 (Dimas)
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-slate-100">
              {scanError && (
                <div className="flex items-start gap-2 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{scanError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={handleScanAndGrade}
                disabled={isScanning || !rawImageUrl}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
              >
                {isScanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Membaca & Merekap Jawaban...
                  </>
                ) : (
                  <>
                    <ScanLine className="w-4 h-4" />
                    Scan, Simpan & Koreksi Otomatis
                  </>
                )}
              </button>
              <div className="text-xs text-slate-500 text-center">
                Mengacu pada {activeExam.questions.length} butir kunci soal · KKM{' '}
                {activeExam.passingScore}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Active Scanned Student Result & Post-Scan Model Selection */}
      {currentSubmission && (
        <div ref={resultRef} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-display font-semibold text-slate-900">
              Hasil Scan & Penyesuaian Poin Manual
            </h2>
            <span className="text-xs text-slate-500">
              Pilih model hasil scan (diperbaiki otomatis atau dokumen asli) · Semua poin dapat diedit manual
            </span>
          </div>
          <SubmissionReview
            exam={activeExam}
            submission={currentSubmission}
            onUpdateSubmission={onSubmissionUpdated}
            isSaving={isSaving}
          />
        </div>
      )}
    </div>
  );
};
