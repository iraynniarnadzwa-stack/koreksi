import http from 'http';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type { Exam, ExamQuestion, GradedAnswer, StudentSubmission } from './src/types/exam.ts';
import {
  attachWebSocketServer,
  broadcastExamCreatedOrUpdated,
  broadcastExamDeleted,
  broadcastSubmissionCreatedOrUpdated,
  broadcastSubmissionDeleted,
  broadcastUserCreatedOrUpdated,
  broadcastUserDeleted,
  issueWsTicket,
} from './server/realtime.ts';
import {
  adminCreateUser,
  adminDeleteUser,
  adminUpdateUser,
  authenticateUser,
  changeOwnPassword,
  claimAdminPassword,
  createExam,
  createSubmission,
  deleteExam,
  deleteSubmission,
  getExamById,
  getSubmissionById,
  getUserByUid,
  isAdminConfigured,
  isEnvAdminConfigured,
  isValidSafeId,
  listAllExams,
  listAllUsers,
  listExamsForUser,
  listSubmissionsForExam,
  readSubmissionScanImages,
  signToken,
  toPublicUser,
  updateExam,
  updateSubmission,
  verifyToken,
  type StoredUser,
} from './server/store.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface AuthenticatedRequest extends Request {
  currentUser?: StoredUser;
}

/* Rate Limiters */

const AI_RATE_WINDOW_MS = 60_000;
const AI_RATE_MAX = 30;
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkAiRateLimit(uid: string): boolean {
  const now = Date.now();
  const entry = aiRateBuckets.get(uid);
  if (!entry || entry.resetAt <= now) {
    aiRateBuckets.set(uid, { count: 1, resetAt: now + AI_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= AI_RATE_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

const LOGIN_RATE_WINDOW_MS = 5 * 60_000;
const LOGIN_RATE_MAX = 15;
const loginRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkLoginRateLimit(key: string): boolean {
  const now = Date.now();
  const entry = loginRateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    loginRateBuckets.set(key, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= LOGIN_RATE_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

/* Image Helpers */

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const MAX_IMAGE_BASE64_LENGTH = 18 * 1024 * 1024; // ~13.5MB binary

function extractBase64Payload(
  dataUrlOrBase64: string,
  fallbackMime = 'image/jpeg'
): { mimeType: string; data: string } | null {
  if (typeof dataUrlOrBase64 !== 'string' || dataUrlOrBase64.length === 0) {
    return null;
  }
  if (dataUrlOrBase64.length > MAX_IMAGE_BASE64_LENGTH) {
    return null;
  }
  const match = /^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/.exec(
    dataUrlOrBase64.trim()
  );
  if (match) {
    const mime = match[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) return null;
    return { mimeType: mime === 'image/jpg' ? 'image/jpeg' : mime, data: match[2] };
  }
  const cleanMime = fallbackMime.toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(cleanMime)) return null;
  const cleanData = dataUrlOrBase64.trim();
  if (!/^[A-Za-z0-9+/=]+$/.test(cleanData)) return null;
  return {
    mimeType: cleanMime === 'image/jpg' ? 'image/jpeg' : cleanMime,
    data: cleanData,
  };
}

function normalizeLetterChoice(val: string, maxLetters = 26): string {
  const cleaned = val.trim().toUpperCase().replace(/[^A-Z]/g, '');
  if (cleaned.length === 1) {
    const code = cleaned.charCodeAt(0) - 65;
    if (code >= 0 && code < maxLetters) return cleaned;
  }
  return val.trim().toUpperCase();
}

/* Auth & RBAC Middlewares */

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
    });
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    return res.status(401).json({
      error: 'Sesi login berakhir atau tidak valid. Silakan login ulang.',
    });
  }

  const user = getUserByUid(payload.uid);
  if (!user) {
    return res.status(401).json({
      error: 'Akun pengguna tidak ditemukan.',
    });
  }
  if (user.tokenVersion !== payload.tv) {
    return res.status(401).json({
      error: 'Sesi login telah dicabut. Silakan login kembali.',
    });
  }
  if (user.status === 'suspended') {
    return res.status(403).json({
      error: 'Akun Anda sedang dinonaktifkan oleh Admin Sekolah.',
    });
  }

  req.currentUser = user;
  return next();
}

function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  if (!req.currentUser || req.currentUser.role !== 'admin') {
    return res.status(403).json({
      error: 'Akses ditolak. Fitur ini hanya tersedia untuk Admin Sekolah.',
    });
  }
  return next();
}

/* Express App Setup */

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  next();
});
app.use(express.json({ limit: '25mb' }));

/* Auth Routes */

app.get('/api/auth/status', (_req: Request, res: Response) => {
  return res.json({
    adminConfigured: isAdminConfigured(),
    envAdminOverride: isEnvAdminConfigured(),
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const clientIp = req.ip || 'unknown';
  if (!checkLoginRateLimit(`ip:${clientIp}`)) {
    return res.status(429).json({
      error: 'Terlalu banyak percobaan login. Tunggu beberapa menit lalu coba lagi.',
    });
  }

  const { username, password } = req.body as {
    username?: string;
    password?: string;
  };

  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({
      error: 'Username dan password wajib diisi.',
    });
  }

  const cleanUsername = username.trim();
  if (!cleanUsername || !password) {
    return res.status(400).json({
      error: 'Username dan password tidak boleh kosong.',
    });
  }

  const result = authenticateUser(cleanUsername, password);
  if (!result.ok) {
    if (result.code === 'ADMIN_NOT_CLAIMED') {
      return res.status(403).json({
        code: 'ADMIN_NOT_CLAIMED',
        error:
          'Password Admin belum diatur. Gunakan menu "Atur Password Admin Pertama Kali" di bawah untuk mengaktifkan akun admin.',
      });
    }
    if (result.code === 'SUSPENDED') {
      return res.status(403).json({
        error: 'Akun Anda sedang dinonaktifkan oleh Admin Sekolah.',
      });
    }
    return res.status(401).json({
      error: 'Username atau password salah.',
    });
  }

  const token = signToken(result.user);
  return res.json({
    token,
    user: toPublicUser(result.user),
  });
});

app.post('/api/auth/claim-admin', (req: Request, res: Response) => {
  if (isAdminConfigured()) {
    return res.status(409).json({
      error: 'Password admin sudah dikonfigurasi dan tidak dapat diklaim ulang.',
    });
  }

  const { password } = req.body as { password?: string };
  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({
      error: 'Password admin baru minimal 8 karakter.',
    });
  }

  const claimed = claimAdminPassword(password);
  if (!claimed) {
    return res.status(409).json({
      error: 'Password admin sudah diatur sebelumnya.',
    });
  }

  const token = signToken(claimed);
  return res.json({
    token,
    user: toPublicUser(claimed),
  });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  return res.json({
    user: toPublicUser(req.currentUser!),
    envAdminOverride:
      req.currentUser!.uid === 'admin_primary' && isEnvAdminConfigured(),
  });
});

app.post(
  '/api/auth/change-password',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
      return res.status(400).json({ error: 'Input password tidak valid.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    }

    const result = changeOwnPassword(
      req.currentUser!.uid,
      currentPassword,
      newPassword
    );
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }

    const token = signToken(result.user);
    return res.json({
      token,
      user: toPublicUser(result.user),
    });
  }
);

app.post(
  '/api/auth/ws-ticket',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const body = (req.body || {}) as { deviceId?: string };
    const ticket = issueWsTicket(
      req.currentUser!.uid,
      req.currentUser!.tokenVersion,
      body.deviceId || ''
    );
    return res.json({ ticket });
  }
);

/* Admin User Management Routes */

app.get(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  (_req: AuthenticatedRequest, res: Response) => {
    return res.json({ users: listAllUsers() });
  }
);

app.post(
  '/api/admin/users',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const { username, password, displayName, subjectSpecialty, nip, schoolName, role } =
      req.body as {
        username?: string;
        password?: string;
        displayName?: string;
        subjectSpecialty?: string;
        nip?: string;
        schoolName?: string;
        role?: 'admin' | 'teacher';
      };

    const created = adminCreateUser({
      username: username || '',
      password: password || '',
      displayName: displayName || username || '',
      subjectSpecialty,
      nip,
      schoolName,
      role,
    });
    if (!created.ok) {
      return res.status(400).json({ error: created.error });
    }
    broadcastUserCreatedOrUpdated('user:created', created.user);
    return res.status(201).json({ user: created.user });
  }
);

app.patch(
  '/api/admin/users/:uid',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const uid = String(req.params.uid || '');
    if (!isValidSafeId(uid)) {
      return res.status(400).json({ error: 'ID user tidak valid.' });
    }
    const patch = req.body as Partial<{
      displayName: string;
      subjectSpecialty: string;
      nip: string;
      schoolName: string;
      role: 'admin' | 'teacher';
      status: 'active' | 'suspended';
      newPassword: string;
    }>;

    const updated = adminUpdateUser(uid, patch);
    if (!updated.ok) {
      return res.status(400).json({ error: updated.error });
    }
    broadcastUserCreatedOrUpdated('user:updated', updated.user);
    return res.json({ user: updated.user });
  }
);

app.delete(
  '/api/admin/users/:uid',
  requireAuth,
  requireAdmin,
  (req: AuthenticatedRequest, res: Response) => {
    const uid = String(req.params.uid || '');
    if (!isValidSafeId(uid)) {
      return res.status(400).json({ error: 'ID user tidak valid.' });
    }
    const deleted = adminDeleteUser(uid, req.currentUser!.uid);
    if (!deleted.ok) {
      return res.status(400).json({ error: deleted.error });
    }
    broadcastUserDeleted(uid);
    return res.json({ ok: true });
  }
);

/* Exam Routes (Ownership or Admin) */

app.get('/api/exams', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const scope = req.query.scope;
  if (scope === 'all') {
    if (req.currentUser!.role !== 'admin') {
      return res.status(403).json({
        error: 'Hanya Admin yang dapat mengakses paket ujian seluruh guru.',
      });
    }
    return res.json({ exams: listAllExams() });
  }
  return res.json({ exams: listExamsForUser(req.currentUser!.uid) });
});

app.post('/api/exams', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const body = req.body as Partial<Exam>;
  const targetOwnerId =
    req.currentUser!.role === 'admin' &&
    typeof body.ownerId === 'string' &&
    isValidSafeId(body.ownerId) &&
    getUserByUid(body.ownerId)
      ? body.ownerId
      : req.currentUser!.uid;

  const created = createExam(targetOwnerId, body);
  broadcastExamCreatedOrUpdated('exam:created', created);
  return res.status(201).json({ exam: created });
});

app.put(
  '/api/exams/:examId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const examId = String(req.params.examId || '');
    const existing = getExamById(examId);
    if (!existing) {
      return res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    }
    if (
      existing.ownerId !== req.currentUser!.uid &&
      req.currentUser!.role !== 'admin'
    ) {
      return res.status(403).json({ error: 'Anda tidak memiliki akses ke paket ujian ini.' });
    }
    const updated = updateExam(examId, req.body as Partial<Exam>);
    if (updated) {
      broadcastExamCreatedOrUpdated('exam:updated', updated);
    }
    return res.json({ exam: updated });
  }
);

app.delete(
  '/api/exams/:examId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const examId = String(req.params.examId || '');
    const existing = getExamById(examId);
    if (!existing) {
      return res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    }
    if (
      existing.ownerId !== req.currentUser!.uid &&
      req.currentUser!.role !== 'admin'
    ) {
      return res.status(403).json({ error: 'Anda tidak memiliki izin menghapus paket ujian ini.' });
    }
    deleteExam(examId);
    broadcastExamDeleted(examId, existing.ownerId);
    return res.json({ ok: true });
  }
);

/* Submission & Scan Media Routes (Ownership of Parent Exam or Admin) */

app.get(
  '/api/exams/:examId/submissions',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const examId = String(req.params.examId || '');
    const exam = getExamById(examId);
    if (!exam) {
      return res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    }
    if (exam.ownerId !== req.currentUser!.uid && req.currentUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Akses ke data nilai siswa ditolak.' });
    }
    return res.json({ submissions: listSubmissionsForExam(examId) });
  }
);

app.post(
  '/api/exams/:examId/submissions',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const examId = String(req.params.examId || '');
    const exam = getExamById(examId);
    if (!exam) {
      return res.status(404).json({ error: 'Paket ujian tidak ditemukan.' });
    }
    if (exam.ownerId !== req.currentUser!.uid && req.currentUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Akses menambah nilai siswa ditolak.' });
    }
    const created = createSubmission(
      exam.ownerId,
      examId,
      req.body as Partial<StudentSubmission>
    );
    broadcastSubmissionCreatedOrUpdated('submission:created', created, exam.ownerId);
    return res.status(201).json({ submission: created });
  }
);

app.get(
  '/api/submissions/:submissionId/media',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const submissionId = String(req.params.submissionId || '');
    const sub = getSubmissionById(submissionId);
    if (!sub) {
      return res.status(404).json({ error: 'Data hasil koreksi tidak ditemukan.' });
    }
    const exam = getExamById(sub.examId);
    const hasAccess =
      sub.ownerId === req.currentUser!.uid ||
      exam?.ownerId === req.currentUser!.uid ||
      req.currentUser!.role === 'admin';
    if (!hasAccess) {
      return res.status(403).json({ error: 'Akses file scan ditolak.' });
    }
    return res.json(readSubmissionScanImages(submissionId));
  }
);

app.put(
  '/api/submissions/:submissionId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const submissionId = String(req.params.submissionId || '');
    const existing = getSubmissionById(submissionId);
    if (!existing) {
      return res.status(404).json({ error: 'Data hasil koreksi tidak ditemukan.' });
    }
    const exam = getExamById(existing.examId);
    const hasAccess =
      existing.ownerId === req.currentUser!.uid ||
      exam?.ownerId === req.currentUser!.uid ||
      req.currentUser!.role === 'admin';
    if (!hasAccess) {
      return res.status(403).json({ error: 'Akses mengubah nilai siswa ditolak.' });
    }
    const updated = updateSubmission(
      submissionId,
      req.body as Partial<StudentSubmission>
    );
    if (updated) {
      broadcastSubmissionCreatedOrUpdated('submission:updated', updated, exam?.ownerId);
    }
    return res.json({ submission: updated });
  }
);

app.delete(
  '/api/submissions/:submissionId',
  requireAuth,
  (req: AuthenticatedRequest, res: Response) => {
    const submissionId = String(req.params.submissionId || '');
    const existing = getSubmissionById(submissionId);
    if (!existing) {
      return res.status(404).json({ error: 'Data hasil koreksi tidak ditemukan.' });
    }
    const exam = getExamById(existing.examId);
    const hasAccess =
      existing.ownerId === req.currentUser!.uid ||
      exam?.ownerId === req.currentUser!.uid ||
      req.currentUser!.role === 'admin';
    if (!hasAccess) {
      return res.status(403).json({ error: 'Akses menghapus nilai siswa ditolak.' });
    }
    deleteSubmission(submissionId);
    broadcastSubmissionDeleted(
      existing.examId,
      submissionId,
      exam?.ownerId || existing.ownerId
    );
    return res.json({ ok: true });
  }
);

/* AI Grading & Answer Key Extraction Routes */

app.post(
  '/api/grade-sheet',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!checkAiRateLimit(req.currentUser!.uid)) {
        return res.status(429).json({
          error:
            'Terlalu banyak permintaan pemindaian. Tunggu satu menit lalu coba lagi.',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY belum dikonfigurasi pada server.',
        });
      }

      const { imageBase64, mimeType, exam, studentHint } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        exam?: {
          id: string;
          title: string;
          subject: string;
          teacherName?: string;
          gradeLevel?: string;
          className: string;
          passingScore: number;
          mcOptionsCount?: number;
          matchingOptionsCount?: number;
          questions: ExamQuestion[];
        };
        studentHint?: {
          name?: string;
          idNumber?: string;
          className?: string;
        };
      };

      if (
        !imageBase64 ||
        !exam ||
        !Array.isArray(exam.questions) ||
        exam.questions.length === 0 ||
        exam.questions.length > 100
      ) {
        return res.status(400).json({
          error:
            'Gambar lembar jawaban dan daftar soal ujian (1–100 butir) wajib disertakan.',
        });
      }

      const parsedImage = extractBase64Payload(
        imageBase64,
        mimeType || 'image/jpeg'
      );
      if (!parsedImage) {
        return res.status(400).json({
          error:
            'Format atau ukuran gambar tidak valid (gunakan JPG/PNG/WebP maksimal 13 MB).',
        });
      }

      const sanitizedQuestions: ExamQuestion[] = exam.questions
        .slice(0, 100)
        .map((q, idx) => ({
          id: String(q.id || `q_${idx + 1}`).slice(0, 64),
          number: Math.max(1, Math.min(200, Math.round(Number(q.number) || idx + 1))),
          type:
            q.type === 'matching' || q.type === 'essay'
              ? q.type
              : 'multiple_choice',
          prompt: String(q.prompt || `Soal No. ${idx + 1}`).slice(0, 1000),
          maxScore: Math.min(1000, Math.max(0.5, Number(q.maxScore) || 1)),
          correctAnswer: String(q.correctAnswer || '-').slice(0, 2000),
          matchingLeft: String(q.matchingLeft || '').slice(0, 500),
          rubricNotes: String(q.rubricNotes || '').slice(0, 1000),
        }));

      const mcLetters = exam.mcOptionsCount === 4 ? 'A, B, C, D' : 'A, B, C, D, E';
      const matchCount = Math.min(
        20,
        Math.max(4, Number(exam.matchingOptionsCount) || 11)
      );
      const matchLastLetter = String.fromCharCode(64 + matchCount);

      const safeTitle = String(exam.title || 'Asesmen').slice(0, 150);
      const safeSubject = String(exam.subject || 'Mata Pelajaran').slice(0, 80);
      const safeTeacher = String(exam.teacherName || '-').slice(0, 100);
      const safeGrade = String(exam.gradeLevel || '').slice(0, 10);
      const safeClass = String(exam.className || '').slice(0, 60);
      const safePassing = Math.min(100, Math.max(0, Number(exam.passingScore) || 75));

      const questionSpec = sanitizedQuestions
        .map((q) => {
          const typeLabel =
            q.type === 'multiple_choice'
              ? 'PILIHAN GANDA'
              : q.type === 'matching'
                ? 'MENJODOHKAN'
                : 'ESSAY';
          const extra =
            q.type === 'matching' && q.matchingLeft
              ? ` | Premis: "${q.matchingLeft}"`
              : q.type === 'essay' && q.rubricNotes
                ? ` | Rubrik: "${q.rubricNotes}"`
                : '';
          return `- questionId: "${q.id}" | type: "${q.type}" | Nomor di Bagian ${typeLabel}: No.${q.number} | Bobot Maks: ${q.maxScore} | Soal/Topik: "${q.prompt}"${extra} | Kunci Jawaban: "${q.correctAnswer}"`;
        })
        .join('\n');

      const prompt = `Anda adalah sistem OCR & korektor Lembar Jawab Ujian (LJK) Indonesia dengan akurasi tinggi.
Pindai gambar lembar jawab siswa berikut dengan sangat teliti untuk ketiga bagian (I. PILIHAN GANDA, II. MENJODOHKAN, dan III. ESSAY).

Informasi Ujian:
- Judul: ${safeTitle}
- Mata Pelajaran: ${safeSubject}
- Guru Pengampu: ${safeTeacher}
- Kelas: Kelas ${safeGrade} (${safeClass})
- KKM: ${safePassing}%

Format Lembar Jawab yang umum digunakan:
1. Header atas: Nama Peserta, Nama Madrasah/Sekolah, Nomor Peserta, Mata Pelajaran, Kelas, Hari/Tanggal.
2. Bagian I. PILIHAN GANDA: Grid tabel bernomor 1..N dengan kotak pilihan huruf (${mcLetters}). Siswa memberi tanda silang (X), centang, lingkaran, atau arsiran pada salah satu huruf.
3. Bagian II. MENJODOHKAN: Matriks tabel bernomor 1..M dengan kolom huruf A sampai ${matchLastLetter}. Siswa memberi tanda silang (X) atau centang pada salah satu sel huruf (misal baris 1 disilang di kolom E -> jawaban = "E").
4. Bagian III. ESSAY: Garis-garis jawaban tulisan tangan siswa di bagian bawah lembar jawab (biasanya diberi nomor 1, 2, dst. atau sesuai urutan).

Daftar Soal & Kunci Jawaban Resmi (GUNAKAN questionId DAN type PERSIS SEPERTI DI BAWAH):
${questionSpec}

Aturan Koreksi Wajib:
1. Identitas Siswa: Baca Nama Peserta, Nomor Peserta/NIS, dan Kelas dari header lembar jawab. Jika kosong atau tidak terbaca, gunakan hint (${String(studentHint?.name || '-').slice(0, 100)} / ${String(studentHint?.idNumber || '-').slice(0, 50)} / ${String(studentHint?.className || safeClass).slice(0, 60)}) atau "Siswa Tanpa Nama" jika nama kosong.
2. Bagian PILIHAN GANDA: Baca tanda silang/lingkaran/arsiran pada tiap nomor. Keluarkan huruf tunggal (misal "A", "B", "C", "D", atau "E"), atau "KOSONG" jika tidak ada tanda, atau "GANDA" jika lebih dari satu kotak disilang tanpa coretan batal. Jika ragu/coretan kurang jelas, set aiConfidence = "low".
3. Bagian MENJODOHKAN: Baca posisi kolom huruf (A..${matchLastLetter}) yang ditandai pada setiap baris nomor menjodohkan! Keluarkan huruf kolomnya (misal "E", "B", "D", "C", "A"), atau "KOSONG" jika baris tersebut kosong. Jika kunci jawaban berupa deskripsi teks, cocokkan makna/kode hurufnya; jika kunci jawaban berupa huruf (misal "E"), cocokkan hurufnya persis.
4. Bagian ESSAY: Transkripsikan tulisan tangan siswa secara lengkap dan akurat. Nilai secara objektif berdasarkan kesesuaian konsep dengan Kunci Jawaban & Rubrik (skor proporsional antara 0 hingga maxScore). Jika bagian essay masih kosong pada lembar jawab, tulis "KOSONG" dan beri skor 0 dengan aiReason "Jawaban essay tidak diisi pada lembar jawab."
5. Kembalikan array gradedAnswers berisi TEPAT ${sanitizedQuestions.length} item, satu untuk setiap questionId di atas! Jangan sampai tertukar antara nomor 1 Pilihan Ganda dan nomor 1 Menjodohkan/Essay — selalu isi questionId dan type yang sesuai.
6. Berikan aiSummary ringkas dalam bahasa Indonesia (kekuatan, kelemahan, dan saran belajar).`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsedImage.mimeType,
                data: parsedImage.data,
              },
            },
            { text: prompt },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              studentName: { type: Type.STRING },
              studentIdNumber: { type: Type.STRING },
              className: { type: Type.STRING },
              aiSummary: { type: Type.STRING },
              gradedAnswers: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    questionId: { type: Type.STRING },
                    type: { type: Type.STRING },
                    number: { type: Type.INTEGER },
                    studentAnswer: { type: Type.STRING },
                    isCorrect: { type: Type.BOOLEAN },
                    aiScore: { type: Type.NUMBER },
                    aiConfidence: { type: Type.STRING },
                    aiReason: { type: Type.STRING },
                  },
                  required: [
                    'questionId',
                    'type',
                    'number',
                    'studentAnswer',
                    'isCorrect',
                    'aiScore',
                    'aiConfidence',
                    'aiReason',
                  ],
                },
              },
            },
            required: [
              'studentName',
              'studentIdNumber',
              'className',
              'aiSummary',
              'gradedAnswers',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText) as {
        studentName: string;
        studentIdNumber: string;
        className: string;
        aiSummary: string;
        gradedAnswers: Array<{
          questionId: string;
          type?: string;
          number: number;
          studentAnswer: string;
          isCorrect: boolean;
          aiScore: number;
          aiConfidence: string;
          aiReason: string;
        }>;
      };

      const rawAnswers = Array.isArray(parsed.gradedAnswers)
        ? parsed.gradedAnswers
        : [];
      const byId = new Map(rawAnswers.map((a) => [a.questionId, a]));

      const answers: GradedAnswer[] = sanitizedQuestions.map((q) => {
        const matched =
          byId.get(q.id) ||
          rawAnswers.find((a) => a.type === q.type && a.number === q.number);
        const studentAnswer = (matched?.studentAnswer ?? 'KOSONG')
          .trim()
          .slice(0, 4000);
        let aiScore = typeof matched?.aiScore === 'number' ? matched.aiScore : 0;
        aiScore = Math.max(0, Math.min(q.maxScore, Number(aiScore.toFixed(2))));

        let isCorrect = Boolean(matched?.isCorrect);
        if (q.type === 'multiple_choice') {
          const normStudent = normalizeLetterChoice(
            studentAnswer,
            exam.mcOptionsCount === 4 ? 4 : 5
          );
          const normKey = normalizeLetterChoice(
            q.correctAnswer,
            exam.mcOptionsCount === 4 ? 4 : 5
          );
          if (normStudent.length === 1 && normKey.length === 1) {
            isCorrect = normStudent === normKey;
            aiScore = isCorrect ? q.maxScore : 0;
          } else if (studentAnswer === 'KOSONG' || studentAnswer === 'GANDA') {
            isCorrect = false;
            aiScore = 0;
          }
        } else if (q.type === 'matching') {
          const normKey = normalizeLetterChoice(q.correctAnswer, 20);
          const normStudent = normalizeLetterChoice(studentAnswer, 20);
          if (normKey.length === 1 && normStudent.length === 1) {
            isCorrect = normStudent === normKey;
            aiScore = isCorrect ? q.maxScore : 0;
          } else if (studentAnswer === 'KOSONG') {
            isCorrect = false;
            aiScore = 0;
          }
        } else if (q.type === 'essay') {
          isCorrect = aiScore >= q.maxScore * 0.6;
        }

        const rawConf = (matched?.aiConfidence || 'medium').toLowerCase();
        const aiConfidence =
          rawConf === 'high' || rawConf === 'low' ? rawConf : 'medium';

        return {
          questionId: q.id,
          number: q.number,
          type: q.type,
          studentAnswer,
          correctAnswer: q.correctAnswer,
          isCorrect,
          aiScore,
          score: aiScore,
          maxScore: q.maxScore,
          aiConfidence,
          aiReason: String(
            matched?.aiReason || 'Dikoreksi otomatis oleh AI.'
          ).slice(0, 1000),
          isManuallyEdited: false,
          teacherNote: '',
        };
      });

      return res.json({
        studentName: (
          studentHint?.name?.trim() ||
          parsed.studentName?.trim() ||
          'Siswa Tanpa Nama'
        ).slice(0, 120),
        studentIdNumber: (
          studentHint?.idNumber?.trim() ||
          parsed.studentIdNumber?.trim() ||
          ''
        ).slice(0, 50),
        className: (
          studentHint?.className?.trim() ||
          parsed.className?.trim() ||
          safeClass
        ).slice(0, 60),
        aiSummary: String(parsed.aiSummary || 'Koreksi selesai.').slice(0, 2000),
        answers,
      });
    } catch (err: unknown) {
      console.error('Error in /api/grade-sheet:', err);
      return res.status(500).json({
        error:
          'Gagal memproses lembar jawaban dengan AI. Coba beberapa saat lagi.',
      });
    }
  }
);

app.post(
  '/api/extract-key',
  requireAuth,
  async (req: AuthenticatedRequest, res: Response) => {
    try {
      if (!checkAiRateLimit(req.currentUser!.uid)) {
        return res.status(429).json({
          error:
            'Terlalu banyak permintaan ekstraksi kunci. Tunggu satu menit lalu coba lagi.',
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY belum dikonfigurasi pada server.',
        });
      }

      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64) {
        return res
          .status(400)
          .json({ error: 'Gambar kunci jawaban tidak ditemukan.' });
      }

      const parsedImage = extractBase64Payload(
        imageBase64,
        mimeType || 'image/jpeg'
      );
      if (!parsedImage) {
        return res.status(400).json({
          error:
            'Format atau ukuran gambar tidak valid (gunakan JPG/PNG/WebP maksimal 13 MB).',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: parsedImage.mimeType,
                data: parsedImage.data,
              },
            },
            {
              text: `Ekstrak daftar soal dan kunci jawaban dari gambar dokumen ini ke dalam format terstruktur. Identifikasi jenis setiap soal:
- "multiple_choice" untuk Pilihan Ganda (A/B/C/D/E)
- "matching" untuk Menjodohkan (isi correctAnswer dengan huruf atau pasangan benarnya)
- "essay" untuk Uraian/Essay (isi correctAnswer dengan poin-poin jawaban kunci dan rubricNotes dengan panduan penilaian)
Berikan bobot maxScore yang masuk akal jika tidak tertera di dokumen.`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              subject: { type: Type.STRING },
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    number: { type: Type.INTEGER },
                    type: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    maxScore: { type: Type.NUMBER },
                    correctAnswer: { type: Type.STRING },
                    matchingLeft: { type: Type.STRING },
                    rubricNotes: { type: Type.STRING },
                  },
                  required: ['number', 'type', 'prompt', 'maxScore', 'correctAnswer'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        title?: string;
        subject?: string;
        questions?: Array<{
          number: number;
          type: string;
          prompt: string;
          maxScore: number;
          correctAnswer: string;
          matchingLeft?: string;
          rubricNotes?: string;
        }>;
      };

      const normalizedQuestions: ExamQuestion[] = (parsed.questions || [])
        .slice(0, 100)
        .map((q, idx) => {
          const validType =
            q.type === 'matching' || q.type === 'essay'
              ? q.type
              : 'multiple_choice';
          return {
            id: `q_${Date.now()}_${idx + 1}`,
            number: Math.max(1, Math.round(q.number || idx + 1)),
            type: validType,
            prompt: String(
              q.prompt || `Soal ${validType} No. ${q.number || idx + 1}`
            ).slice(0, 1000),
            maxScore:
              q.maxScore > 0
                ? Math.min(1000, q.maxScore)
                : validType === 'essay'
                  ? 10
                  : 2,
            correctAnswer: String(q.correctAnswer || '-').slice(0, 2000),
            matchingLeft: String(q.matchingLeft || '').slice(0, 500),
            rubricNotes: String(q.rubricNotes || '').slice(0, 1000),
          };
        });

      return res.json({
        title: String(parsed.title || '').slice(0, 150),
        subject: String(parsed.subject || '').slice(0, 80),
        questions: normalizedQuestions,
      });
    } catch (err: unknown) {
      console.error('Error in /api/extract-key:', err);
      return res.status(500).json({
        error: 'Gagal mengekstrak kunci jawaban dari gambar.',
      });
    }
  }
);

async function startServer() {
  const port = 3000;
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  attachWebSocketServer(server);

  server.listen(port, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
}

startServer();
