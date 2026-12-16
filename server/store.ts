import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  Exam,
  ExamQuestion,
  GradedAnswer,
  StudentSubmission,
  UserProfile,
  UserRole,
  UserStatus,
} from '../src/types/exam.ts';

export interface StoredUser extends UserProfile {
  usernameKey: string;
  passwordHash: string;
  tokenVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface SubmissionRecord extends StudentSubmission {
  createdAt: number;
  updatedAt: number;
}

interface DatabaseSchema {
  version: number;
  users: Record<string, StoredUser>;
  exams: Record<string, Exam>;
  submissions: Record<string, SubmissionRecord>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.resolve(DATA_DIR, 'korektor-db.json');
const SCANS_DIR = path.resolve(DATA_DIR, 'scans');

// Ephemeral fallback only for dev/restart convenience when SESSION_SECRET isn't configured in env.
// Never hardcoded or written to .env.example.
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
function getSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  return fromEnv.length >= 16 ? fromEnv : EPHEMERAL_SECRET;
}

export function normalizeUsernameKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

export function sanitizeSafeId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 64);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_${Date.now()}`;
}

export function isValidSafeId(id: string): boolean {
  return /^[a-zA-Z0-9_\-]{1,64}$/.test(id);
}

/* Password Hashing (scrypt + random per-user salt + timingSafeEqual) */

export function hashPassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plainPassword: string, storedHash: string): boolean {
  if (!plainPassword || !storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, hexHash] = storedHash.split(':');
  if (!salt || !hexHash || !/^[0-9a-f]+$/i.test(hexHash)) {
    return false;
  }
  try {
    const expectedBuf = Buffer.from(hexHash, 'hex');
    const actualBuf = crypto.scryptSync(plainPassword, salt, expectedBuf.length);
    if (expectedBuf.length !== actualBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

export function verifyPlaintextConstantTime(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/* HMAC-SHA256 Signed Session Tokens */

export interface TokenPayload {
  uid: string;
  role: UserRole;
  tv: number;
  exp: number;
}

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export function signToken(user: Pick<StoredUser, 'uid' | 'role' | 'tokenVersion'>): string {
  const payload: TokenPayload = {
    uid: user.uid,
    role: user.role,
    tv: user.tokenVersion,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(encodedPayload)
      .digest('base64url');
    const a = Buffer.from(providedSig, 'utf-8');
    const b = Buffer.from(expectedSig, 'utf-8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8')
    ) as TokenPayload;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      (parsed.role !== 'admin' && parsed.role !== 'teacher') ||
      typeof parsed.tv !== 'number' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/* Initial Seed Data (No plaintext passwords in code or disk) */

const SAMPLE_MC_KEYS = [
  'C', 'A', 'D', 'B', 'E', 'A', 'C', 'D', 'B', 'E',
  'B', 'D', 'A', 'E', 'C', 'D', 'B', 'A', 'C', 'E',
  'A', 'C', 'B', 'D', 'E', 'C', 'A', 'D', 'B', 'E',
  'D', 'B', 'C', 'A', 'E',
];
const SAMPLE_MATCH_KEYS = ['E', 'B', 'D', 'C', 'A'];

function createStarterBiologiExam(ownerId: string): Exam {
  const now = Date.now();
  return {
    id: 'exam_asas_ma_biologi_siti',
    ownerId,
    title: 'Asesmen Sumatif Akhir Semester (ASAS) Gasal',
    subject: 'Biologi',
    teacherName: 'Ibu Siti Aminah, S.Pd.',
    gradeLevel: '11',
    className: 'XI IPA 2',
    schoolName: 'Madrasah Aliyah Negeri 1',
    passingScore: 75,
    mcOptionsCount: 5,
    matchingOptionsCount: 11,
    createdAt: now,
    updatedAt: now,
    questions: [
      ...SAMPLE_MC_KEYS.map((key, idx): ExamQuestion => ({
        id: `mc_${idx + 1}`,
        number: idx + 1,
        type: 'multiple_choice',
        prompt: `Pilihan Ganda No. ${idx + 1}`,
        maxScore: 1,
        correctAnswer: key,
      })),
      ...SAMPLE_MATCH_KEYS.map((key, idx): ExamQuestion => ({
        id: `match_${idx + 1}`,
        number: idx + 1,
        type: 'matching',
        prompt: `Menjodohkan No. ${idx + 1}`,
        matchingLeft: `Premis ${idx + 1}`,
        maxScore: 3,
        correctAnswer: key,
      })),
      {
        id: 'essay_1',
        number: 1,
        type: 'essay',
        prompt:
          'Jelaskan perbedaan utama respirasi aerob dan anaerob dilihat dari kebutuhan oksigen dan jumlah ATP yang dihasilkan!',
        maxScore: 25,
        correctAnswer:
          'Respirasi aerob membutuhkan oksigen bebas (O2) dan menghasilkan 36-38 ATP per molekul glukosa, sedangkan respirasi anaerob berlangsung tanpa oksigen dan hanya menghasilkan 2 ATP.',
        rubricNotes: 'Kebutuhan O2 (10 poin), Perbandingan ATP (15 poin).',
      },
      {
        id: 'essay_2',
        number: 2,
        type: 'essay',
        prompt:
          'Mengapa suhu terlalu tinggi di atas suhu optimum dapat menurunkan laju kerja enzim?',
        maxScore: 25,
        correctAnswer:
          'Suhu tinggi menyebabkan denaturasi protein enzim sehingga struktur sisi aktif berubah dan tidak dapat mengikat substrat.',
        rubricNotes: 'Denaturasi protein (15 poin), perubahan sisi aktif (10 poin).',
      },
    ],
  };
}

// Pre-computed scrypt salt:hash for sample teacher Siti Aminah
const SAMPLE_TEACHER_HASH =
  'deecd03689f347bfd24e23d983b31455:8acc4931746fb5ac0fb97f0c2d0a1738df4e59efaf97dc6dcf02510a7ccc28bfee0cedca33e44050272a297a26c98b1bb376c478e59f421982f0e6fc05e06d4e';

function buildInitialDb(): DatabaseSchema {
  const now = Date.now();
  const adminUser: StoredUser = {
    uid: 'admin_primary',
    username: 'admin',
    usernameKey: 'admin',
    displayName: 'Administrator Sekolah',
    subjectSpecialty: 'Koordinator Ujian & Kurikulum',
    nip: '',
    schoolName: 'Madrasah Aliyah Negeri 1',
    role: 'admin',
    status: 'active',
    passwordHash: '',
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  const sampleTeacher: StoredUser = {
    uid: 'teacher_siti_aminah',
    username: 'Siti Aminah',
    usernameKey: 'sitiaminah',
    displayName: 'Ibu Siti Aminah, S.Pd.',
    subjectSpecialty: 'Biologi',
    nip: '198705122011012008',
    schoolName: 'Madrasah Aliyah Negeri 1',
    role: 'teacher',
    status: 'active',
    passwordHash: SAMPLE_TEACHER_HASH,
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  const starterExam = createStarterBiologiExam(sampleTeacher.uid);

  return {
    version: 1,
    users: {
      [adminUser.uid]: adminUser,
      [sampleTeacher.uid]: sampleTeacher,
    },
    exams: {
      [starterExam.id]: starterExam,
    },
    submissions: {},
  };
}

function ensureStorageDirs() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(SCANS_DIR)) {
    fs.mkdirSync(SCANS_DIR, { recursive: true, mode: 0o700 });
  }
}

let dbCache: DatabaseSchema | null = null;

function loadDb(): DatabaseSchema {
  if (dbCache) return dbCache;
  ensureStorageDirs();
  if (fs.existsSync(DB_FILE)) {
    try {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as DatabaseSchema;
      if (parsed && typeof parsed === 'object' && parsed.users && parsed.exams && parsed.submissions) {
        dbCache = parsed;
        return dbCache;
      }
    } catch (err) {
      console.error('Failed to parse database file, re-initializing:', err);
    }
  }
  const initial = buildInitialDb();
  persistDb(initial);
  return initial;
}

function persistDb(db: DatabaseSchema) {
  ensureStorageDirs();
  dbCache = db;
  const tmpFile = path.resolve(DATA_DIR, `korektor-db.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, DB_FILE);
}

/* Public User Projection (Never expose passwordHash / tokenVersion) */

export function toPublicUser(u: StoredUser): UserProfile {
  return {
    uid: u.uid,
    username: u.username,
    displayName: u.displayName,
    subjectSpecialty: u.subjectSpecialty,
    nip: u.nip,
    schoolName: u.schoolName,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

/* Auth Helpers */

export function getEnvAdminPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

export function isEnvAdminConfigured(): boolean {
  return getEnvAdminPasscode().length > 0;
}

export function isAdminConfigured(): boolean {
  if (isEnvAdminConfigured()) return true;
  const db = loadDb();
  const primary = db.users['admin_primary'];
  return Boolean(primary && primary.passwordHash && primary.passwordHash.includes(':'));
}

export function getUserByUid(uid: string): StoredUser | null {
  const db = loadDb();
  return db.users[uid] || null;
}

export function findUserByUsername(username: string): StoredUser | null {
  const key = normalizeUsernameKey(username);
  if (!key) return null;
  const db = loadDb();
  for (const user of Object.values(db.users)) {
    if (user.usernameKey === key) {
      return user;
    }
  }
  return null;
}

export function authenticateUser(
  username: string,
  password: string
):
  | { ok: true; user: StoredUser }
  | { ok: false; code: 'INVALID_CREDENTIALS' | 'SUSPENDED' | 'ADMIN_NOT_CLAIMED' } {
  const user = findUserByUsername(username);
  if (!user) {
    return { ok: false, code: 'INVALID_CREDENTIALS' };
  }

  // Admin account supports ADMIN_PASSCODE env override OR claimed scrypt hash
  if (user.uid === 'admin_primary') {
    const envPasscode = getEnvAdminPasscode();
    if (envPasscode.length > 0) {
      if (!verifyPlaintextConstantTime(password, envPasscode)) {
        return { ok: false, code: 'INVALID_CREDENTIALS' };
      }
    } else if (!user.passwordHash) {
      return { ok: false, code: 'ADMIN_NOT_CLAIMED' };
    } else if (!verifyPassword(password, user.passwordHash)) {
      return { ok: false, code: 'INVALID_CREDENTIALS' };
    }
  } else {
    if (!verifyPassword(password, user.passwordHash)) {
      return { ok: false, code: 'INVALID_CREDENTIALS' };
    }
  }

  if (user.status === 'suspended') {
    return { ok: false, code: 'SUSPENDED' };
  }

  return { ok: true, user };
}

export function claimAdminPassword(newPassword: string): StoredUser | null {
  if (isAdminConfigured()) {
    return null; // Already configured — permanently locked
  }
  const db = loadDb();
  const admin = db.users['admin_primary'];
  if (!admin || admin.passwordHash) {
    return null;
  }
  const now = Date.now();
  const updated: StoredUser = {
    ...admin,
    passwordHash: hashPassword(newPassword),
    tokenVersion: admin.tokenVersion + 1,
    updatedAt: now,
  };
  db.users[admin.uid] = updated;
  persistDb(db);
  return updated;
}

export function changeOwnPassword(
  uid: string,
  currentPassword: string,
  newPassword: string
): { ok: true; user: StoredUser } | { ok: false; error: string } {
  const db = loadDb();
  const user = db.users[uid];
  if (!user) {
    return { ok: false, error: 'Akun tidak ditemukan.' };
  }
  if (uid === 'admin_primary' && isEnvAdminConfigured()) {
    return {
      ok: false,
      error:
        'Password admin utama dikelola melalui variabel lingkungan ADMIN_PASSCODE.',
    };
  }
  if (!verifyPassword(currentPassword, user.passwordHash)) {
    return { ok: false, error: 'Password saat ini tidak sesuai.' };
  }
  const updated: StoredUser = {
    ...user,
    passwordHash: hashPassword(newPassword),
    tokenVersion: user.tokenVersion + 1,
    updatedAt: Date.now(),
  };
  db.users[uid] = updated;
  persistDb(db);
  return { ok: true, user: updated };
}

/* Admin User Management */

export function listAllUsers(): UserProfile[] {
  const db = loadDb();
  return Object.values(db.users)
    .map(toPublicUser)
    .sort((a, b) => a.displayName.localeCompare(b.displayName, 'id'));
}

export function adminCreateUser(input: {
  username: string;
  password: string;
  displayName: string;
  subjectSpecialty?: string;
  nip?: string;
  schoolName?: string;
  role?: UserRole;
}): { ok: true; user: UserProfile } | { ok: false; error: string } {
  const cleanUsername = String(input.username || '').trim().slice(0, 60);
  const usernameKey = normalizeUsernameKey(cleanUsername);
  if (usernameKey.length < 3) {
    return { ok: false, error: 'Username minimal 3 karakter.' };
  }
  if (findUserByUsername(cleanUsername)) {
    return { ok: false, error: 'Username tersebut sudah digunakan.' };
  }
  if (!input.password || input.password.length < 6) {
    return { ok: false, error: 'Password minimal 6 karakter.' };
  }

  const db = loadDb();
  const now = Date.now();
  const uid = `user_${sanitizeSafeId(usernameKey, 'u').slice(0, 20)}_${crypto
    .randomBytes(3)
    .toString('hex')}`;

  const created: StoredUser = {
    uid,
    username: cleanUsername,
    usernameKey,
    displayName: String(input.displayName || cleanUsername).trim().slice(0, 120),
    subjectSpecialty: String(input.subjectSpecialty || '').trim().slice(0, 80),
    nip: String(input.nip || '').trim().slice(0, 50),
    schoolName: String(input.schoolName || 'Madrasah Aliyah Negeri 1')
      .trim()
      .slice(0, 120),
    role: input.role === 'admin' ? 'admin' : 'teacher',
    status: 'active',
    passwordHash: hashPassword(input.password),
    tokenVersion: 1,
    createdAt: now,
    updatedAt: now,
  };

  db.users[uid] = created;
  persistDb(db);
  return { ok: true, user: toPublicUser(created) };
}

export function adminUpdateUser(
  targetUid: string,
  patch: Partial<{
    displayName: string;
    subjectSpecialty: string;
    nip: string;
    schoolName: string;
    role: UserRole;
    status: UserStatus;
    newPassword: string;
  }>
): { ok: true; user: UserProfile } | { ok: false; error: string } {
  const db = loadDb();
  const existing = db.users[targetUid];
  if (!existing) {
    return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
  }

  const isPrimaryAdmin = targetUid === 'admin_primary';
  let nextRole = existing.role;
  let nextStatus = existing.status;
  let bumpToken = false;
  let nextPasswordHash = existing.passwordHash;

  if (!isPrimaryAdmin) {
    if (patch.role === 'admin' || patch.role === 'teacher') {
      if (patch.role !== existing.role) bumpToken = true;
      nextRole = patch.role;
    }
    if (patch.status === 'active' || patch.status === 'suspended') {
      if (patch.status !== existing.status) bumpToken = true;
      nextStatus = patch.status;
    }
  }

  if (typeof patch.newPassword === 'string' && patch.newPassword.length > 0) {
    if (isPrimaryAdmin && isEnvAdminConfigured()) {
      return {
        ok: false,
        error:
          'Password admin utama dikelola melalui environment ADMIN_PASSCODE.',
      };
    }
    if (patch.newPassword.length < 6) {
      return { ok: false, error: 'Password baru minimal 6 karakter.' };
    }
    nextPasswordHash = hashPassword(patch.newPassword);
    bumpToken = true;
  }

  const updated: StoredUser = {
    ...existing,
    displayName:
      patch.displayName !== undefined
        ? String(patch.displayName || existing.displayName).trim().slice(0, 120)
        : existing.displayName,
    subjectSpecialty:
      patch.subjectSpecialty !== undefined
        ? String(patch.subjectSpecialty).trim().slice(0, 80)
        : existing.subjectSpecialty,
    nip:
      patch.nip !== undefined
        ? String(patch.nip).trim().slice(0, 50)
        : existing.nip,
    schoolName:
      patch.schoolName !== undefined
        ? String(patch.schoolName).trim().slice(0, 120)
        : existing.schoolName,
    role: nextRole,
    status: nextStatus,
    passwordHash: nextPasswordHash,
    tokenVersion: bumpToken ? existing.tokenVersion + 1 : existing.tokenVersion,
    updatedAt: Date.now(),
  };

  db.users[targetUid] = updated;
  persistDb(db);
  return { ok: true, user: toPublicUser(updated) };
}

export function adminDeleteUser(
  targetUid: string,
  actingAdminUid: string
): { ok: true } | { ok: false; error: string } {
  if (targetUid === 'admin_primary') {
    return { ok: false, error: 'Akun admin utama tidak dapat dihapus.' };
  }
  if (targetUid === actingAdminUid) {
    return { ok: false, error: 'Tidak dapat menghapus akun Anda sendiri saat sedang login.' };
  }
  const db = loadDb();
  if (!db.users[targetUid]) {
    return { ok: false, error: 'Akun pengguna tidak ditemukan.' };
  }
  delete db.users[targetUid];
  persistDb(db);
  return { ok: true };
}

/* Exams CRUD */

function sanitizeQuestionsInput(rawQuestions: ExamQuestion[]): ExamQuestion[] {
  return (Array.isArray(rawQuestions) ? rawQuestions : [])
    .slice(0, 100)
    .map((q, idx) => ({
      id: sanitizeSafeId(q.id || `q_${idx + 1}`, 'q').slice(0, 64),
      number: Math.max(1, Math.min(200, Math.round(Number(q.number) || idx + 1))),
      type:
        q.type === 'matching' || q.type === 'essay' ? q.type : 'multiple_choice',
      prompt:
        String(q.prompt || `Soal ${idx + 1}`).trim().slice(0, 1000) ||
        `Soal ${idx + 1}`,
      maxScore: Math.min(1000, Math.max(0.5, Number(q.maxScore) || 1)),
      correctAnswer: String(q.correctAnswer || '-').trim().slice(0, 2000) || '-',
      matchingLeft: String(q.matchingLeft || '').slice(0, 500),
      rubricNotes: String(q.rubricNotes || '').slice(0, 1000),
    }));
}

export function listExamsForUser(uid: string): Exam[] {
  const db = loadDb();
  return Object.values(db.exams)
    .filter((ex) => ex.ownerId === uid)
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

export function listAllExams(): Exam[] {
  const db = loadDb();
  return Object.values(db.exams).sort(
    (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0)
  );
}

export function getExamById(examId: string): Exam | null {
  if (!isValidSafeId(examId)) return null;
  const db = loadDb();
  return db.exams[examId] || null;
}

export function createExam(ownerUid: string, input: Partial<Exam>): Exam {
  const db = loadDb();
  const safeId = sanitizeSafeId(input.id || `exam_${Date.now()}`, 'exam');
  const now = Date.now();
  const grade = input.gradeLevel;

  const exam: Exam = {
    id: safeId,
    ownerId: ownerUid,
    title: String(input.title || 'Asesmen Baru').trim().slice(0, 150) || 'Asesmen Baru',
    subject:
      String(input.subject || 'Mata Pelajaran').trim().slice(0, 80) ||
      'Mata Pelajaran',
    teacherName: String(input.teacherName || '').trim().slice(0, 100),
    gradeLevel: grade === '10' || grade === '11' || grade === '12' ? grade : '11',
    className:
      String(input.className || 'Kelas 11').trim().slice(0, 60) || 'Kelas 11',
    schoolName: String(input.schoolName || '').trim().slice(0, 120),
    passingScore: Math.min(100, Math.max(0, Number(input.passingScore) || 75)),
    mcOptionsCount: input.mcOptionsCount === 4 ? 4 : 5,
    matchingOptionsCount: Math.min(
      20,
      Math.max(4, Math.round(Number(input.matchingOptionsCount) || 11))
    ),
    questions: sanitizeQuestionsInput(input.questions || []),
    createdAt: now,
    updatedAt: now,
  };

  db.exams[safeId] = exam;
  persistDb(db);
  return exam;
}

export function updateExam(examId: string, patch: Partial<Exam>): Exam | null {
  if (!isValidSafeId(examId)) return null;
  const db = loadDb();
  const existing = db.exams[examId];
  if (!existing) return null;

  const grade = patch.gradeLevel ?? existing.gradeLevel;
  const updated: Exam = {
    ...existing,
    title:
      patch.title !== undefined
        ? String(patch.title || existing.title).trim().slice(0, 150) ||
          existing.title
        : existing.title,
    subject:
      patch.subject !== undefined
        ? String(patch.subject || existing.subject).trim().slice(0, 80) ||
          existing.subject
        : existing.subject,
    teacherName:
      patch.teacherName !== undefined
        ? String(patch.teacherName).trim().slice(0, 100)
        : existing.teacherName,
    gradeLevel: grade === '10' || grade === '11' || grade === '12' ? grade : '11',
    className:
      patch.className !== undefined
        ? String(patch.className || existing.className).trim().slice(0, 60) ||
          existing.className
        : existing.className,
    schoolName:
      patch.schoolName !== undefined
        ? String(patch.schoolName).trim().slice(0, 120)
        : existing.schoolName,
    passingScore:
      patch.passingScore !== undefined
        ? Math.min(100, Math.max(0, Number(patch.passingScore) || 75))
        : existing.passingScore,
    mcOptionsCount:
      patch.mcOptionsCount !== undefined
        ? patch.mcOptionsCount === 4
          ? 4
          : 5
        : existing.mcOptionsCount,
    matchingOptionsCount:
      patch.matchingOptionsCount !== undefined
        ? Math.min(20, Math.max(4, Math.round(Number(patch.matchingOptionsCount) || 11)))
        : existing.matchingOptionsCount,
    questions:
      patch.questions !== undefined
        ? sanitizeQuestionsInput(patch.questions)
        : existing.questions,
    updatedAt: Date.now(),
  };

  db.exams[examId] = updated;
  persistDb(db);
  return updated;
}

export function deleteExam(examId: string): boolean {
  if (!isValidSafeId(examId)) return false;
  const db = loadDb();
  if (!db.exams[examId]) return false;
  delete db.exams[examId];

  // Cascade delete submissions and their scan image files
  for (const [subId, sub] of Object.entries(db.submissions)) {
    if (sub.examId === examId) {
      deleteSubmissionScanImages(subId);
      delete db.submissions[subId];
    }
  }
  persistDb(db);
  return true;
}

/* Confined Scan Image Storage (.data/scans/) */

function resolveScanImagePath(
  submissionId: string,
  variant: 'enhanced' | 'original'
): string | null {
  if (!isValidSafeId(submissionId)) return null;
  if (variant !== 'enhanced' && variant !== 'original') return null;
  ensureStorageDirs();
  const fileName = `${submissionId}_${variant}.txt`;
  const resolved = path.resolve(SCANS_DIR, fileName);
  if (!resolved.startsWith(SCANS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

const MAX_STORED_DATAURL_CHARS = 18 * 1024 * 1024;

function isValidScanDataUrl(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    val.length > 0 &&
    val.length <= MAX_STORED_DATAURL_CHARS &&
    /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(val)
  );
}

export function saveSubmissionScanImages(
  submissionId: string,
  enhancedDataUrl?: string,
  originalDataUrl?: string
) {
  if (!isValidSafeId(submissionId)) return;
  if (isValidScanDataUrl(enhancedDataUrl)) {
    const p = resolveScanImagePath(submissionId, 'enhanced');
    if (p) fs.writeFileSync(p, enhancedDataUrl, { mode: 0o600 });
  }
  if (isValidScanDataUrl(originalDataUrl)) {
    const p = resolveScanImagePath(submissionId, 'original');
    if (p) fs.writeFileSync(p, originalDataUrl, { mode: 0o600 });
  }
}

export function readSubmissionScanImages(submissionId: string): {
  enhancedImageUrl?: string;
  originalImageUrl?: string;
} {
  if (!isValidSafeId(submissionId)) return {};
  const result: { enhancedImageUrl?: string; originalImageUrl?: string } = {};
  const enhancedPath = resolveScanImagePath(submissionId, 'enhanced');
  const originalPath = resolveScanImagePath(submissionId, 'original');
  if (enhancedPath && fs.existsSync(enhancedPath)) {
    result.enhancedImageUrl = fs.readFileSync(enhancedPath, 'utf-8');
  }
  if (originalPath && fs.existsSync(originalPath)) {
    result.originalImageUrl = fs.readFileSync(originalPath, 'utf-8');
  }
  return result;
}

export function deleteSubmissionScanImages(submissionId: string) {
  for (const variant of ['enhanced', 'original'] as const) {
    const p = resolveScanImagePath(submissionId, variant);
    if (p && fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

/* Submissions CRUD */

function sanitizeAnswersInput(answers: GradedAnswer[]): GradedAnswer[] {
  return (Array.isArray(answers) ? answers : []).slice(0, 100).map((a) => {
    const maxScore = Math.min(1000, Math.max(0.5, Number(a.maxScore) || 1));
    return {
      questionId: sanitizeSafeId(a.questionId || 'q', 'q').slice(0, 64),
      number: Math.max(1, Math.round(Number(a.number) || 1)),
      type:
        a.type === 'matching' || a.type === 'essay' ? a.type : 'multiple_choice',
      studentAnswer: String(a.studentAnswer || '').slice(0, 4000),
      correctAnswer: String(a.correctAnswer || '-').trim().slice(0, 2000) || '-',
      isCorrect: Boolean(a.isCorrect),
      aiScore: Math.min(maxScore, Math.max(0, Number(a.aiScore) || 0)),
      score: Math.min(maxScore, Math.max(0, Number(a.score) || 0)),
      maxScore,
      aiConfidence:
        a.aiConfidence === 'high' || a.aiConfidence === 'low'
          ? a.aiConfidence
          : 'medium',
      aiReason: String(a.aiReason || '').slice(0, 1000),
      isManuallyEdited: Boolean(a.isManuallyEdited),
      teacherNote: String(a.teacherNote || '').slice(0, 1000),
    };
  });
}

function stripImageUrls(sub: SubmissionRecord): StudentSubmission {
  const {
    enhancedImageUrl: _e,
    originalImageUrl: _o,
    previewImageUrl: _p,
    ...rest
  } = sub;
  return rest;
}

export function listSubmissionsForExam(examId: string): StudentSubmission[] {
  if (!isValidSafeId(examId)) return [];
  const db = loadDb();
  return Object.values(db.submissions)
    .filter((s) => s.examId === examId)
    .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    .map(stripImageUrls);
}

export function getSubmissionById(submissionId: string): SubmissionRecord | null {
  if (!isValidSafeId(submissionId)) return null;
  const db = loadDb();
  return db.submissions[submissionId] || null;
}

export function createSubmission(
  ownerUid: string,
  examId: string,
  input: Partial<StudentSubmission>
): StudentSubmission {
  const db = loadDb();
  const safeId = sanitizeSafeId(input.id || `sub_${Date.now()}`, 'sub');
  const now = Date.now();
  const cleanAnswers = sanitizeAnswersInput(input.answers || []);

  const record: SubmissionRecord = {
    id: safeId,
    ownerId: ownerUid,
    examId,
    studentName:
      String(input.studentName || '').trim().slice(0, 120) || 'Siswa Tanpa Nama',
    studentIdNumber: String(input.studentIdNumber || '').slice(0, 50),
    className: String(input.className || '').slice(0, 60),
    status: input.status === 'reviewed' ? 'reviewed' : 'graded',
    scanVariant: input.scanVariant === 'original' ? 'original' : 'enhanced',
    aiSummary: String(input.aiSummary || '').slice(0, 2000),
    mcScore: Number(input.mcScore) || 0,
    mcMaxScore: Number(input.mcMaxScore) || 0,
    matchingScore: Number(input.matchingScore) || 0,
    matchingMaxScore: Number(input.matchingMaxScore) || 0,
    essayScore: Number(input.essayScore) || 0,
    essayMaxScore: Number(input.essayMaxScore) || 0,
    totalScore: Number(input.totalScore) || 0,
    maxTotalScore: Math.max(0.5, Number(input.maxTotalScore) || 1),
    percentage: Math.min(100, Math.max(0, Number(input.percentage) || 0)),
    passed: Boolean(input.passed),
    manualOverrideCount: Math.max(0, Math.round(Number(input.manualOverrideCount) || 0)),
    answers: cleanAnswers,
    createdAt: now,
    updatedAt: now,
  };

  db.submissions[safeId] = record;
  persistDb(db);

  saveSubmissionScanImages(safeId, input.enhancedImageUrl, input.originalImageUrl);

  return stripImageUrls(record);
}

export function updateSubmission(
  submissionId: string,
  patch: Partial<StudentSubmission>
): StudentSubmission | null {
  if (!isValidSafeId(submissionId)) return null;
  const db = loadDb();
  const existing = db.submissions[submissionId];
  if (!existing) return null;

  const updated: SubmissionRecord = {
    ...existing,
    studentName:
      patch.studentName !== undefined
        ? String(patch.studentName || existing.studentName).trim().slice(0, 120) ||
          existing.studentName
        : existing.studentName,
    studentIdNumber:
      patch.studentIdNumber !== undefined
        ? String(patch.studentIdNumber).slice(0, 50)
        : existing.studentIdNumber,
    className:
      patch.className !== undefined
        ? String(patch.className).slice(0, 60)
        : existing.className,
    status: patch.status === 'reviewed' ? 'reviewed' : existing.status,
    scanVariant:
      patch.scanVariant === 'original'
        ? 'original'
        : patch.scanVariant === 'enhanced'
          ? 'enhanced'
          : existing.scanVariant,
    aiSummary:
      patch.aiSummary !== undefined
        ? String(patch.aiSummary).slice(0, 2000)
        : existing.aiSummary,
    mcScore: patch.mcScore !== undefined ? Number(patch.mcScore) || 0 : existing.mcScore,
    mcMaxScore:
      patch.mcMaxScore !== undefined ? Number(patch.mcMaxScore) || 0 : existing.mcMaxScore,
    matchingScore:
      patch.matchingScore !== undefined
        ? Number(patch.matchingScore) || 0
        : existing.matchingScore,
    matchingMaxScore:
      patch.matchingMaxScore !== undefined
        ? Number(patch.matchingMaxScore) || 0
        : existing.matchingMaxScore,
    essayScore:
      patch.essayScore !== undefined ? Number(patch.essayScore) || 0 : existing.essayScore,
    essayMaxScore:
      patch.essayMaxScore !== undefined
        ? Number(patch.essayMaxScore) || 0
        : existing.essayMaxScore,
    totalScore:
      patch.totalScore !== undefined ? Number(patch.totalScore) || 0 : existing.totalScore,
    maxTotalScore:
      patch.maxTotalScore !== undefined
        ? Math.max(0.5, Number(patch.maxTotalScore) || 1)
        : existing.maxTotalScore,
    percentage:
      patch.percentage !== undefined
        ? Math.min(100, Math.max(0, Number(patch.percentage) || 0))
        : existing.percentage,
    passed: patch.passed !== undefined ? Boolean(patch.passed) : existing.passed,
    manualOverrideCount:
      patch.manualOverrideCount !== undefined
        ? Math.max(0, Math.round(Number(patch.manualOverrideCount) || 0))
        : existing.manualOverrideCount,
    answers:
      patch.answers !== undefined
        ? sanitizeAnswersInput(patch.answers)
        : existing.answers,
    updatedAt: Date.now(),
  };

  db.submissions[submissionId] = updated;
  persistDb(db);

  if (patch.enhancedImageUrl || patch.originalImageUrl) {
    saveSubmissionScanImages(
      submissionId,
      patch.enhancedImageUrl,
      patch.originalImageUrl
    );
  }

  return stripImageUrls(updated);
}

export function deleteSubmission(submissionId: string): boolean {
  if (!isValidSafeId(submissionId)) return false;
  const db = loadDb();
  if (!db.submissions[submissionId]) return false;
  delete db.submissions[submissionId];
  persistDb(db);
  deleteSubmissionScanImages(submissionId);
  return true;
}
