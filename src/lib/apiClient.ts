import type {
  Exam,
  ExamQuestion,
  GradedAnswer,
  StudentSubmission,
  UserProfile,
  UserRole,
  UserStatus,
} from '../types/exam';

// Bearer session token is kept strictly in JS memory — NEVER persisted in localStorage or sessionStorage.
let inMemoryAuthToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function clearAuthToken() {
  inMemoryAuthToken = null;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  requireBearer = true
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (requireBearer) {
    if (!inMemoryAuthToken) {
      throw new ApiError(
        'Sesi login tidak ditemukan. Silakan login terlebih dahulu.',
        401
      );
    }
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
  };
  if (!res.ok) {
    throw new ApiError(
      data.error || 'Terjadi kesalahan saat menghubungi server.',
      res.status,
      data.code
    );
  }
  return data;
}

/* Auth API */

export async function getAuthStatus(): Promise<{
  adminConfigured: boolean;
  envAdminOverride: boolean;
}> {
  return apiFetch('/api/auth/status', { method: 'GET' }, false);
}

export async function loginWithUsernamePassword(
  username: string,
  password: string
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>(
    '/api/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    },
    false
  );
  setAuthToken(res.token);
  return res;
}

export async function claimAdminPassword(
  password: string
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>(
    '/api/auth/claim-admin',
    {
      method: 'POST',
      body: JSON.stringify({ password }),
    },
    false
  );
  setAuthToken(res.token);
  return res;
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ token: string; user: UserProfile }> {
  const res = await apiFetch<{ token: string; user: UserProfile }>(
    '/api/auth/change-password',
    {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    },
    true
  );
  setAuthToken(res.token);
  return res;
}

/* Admin Users API */

export async function adminFetchUsers(): Promise<UserProfile[]> {
  const res = await apiFetch<{ users: UserProfile[] }>('/api/admin/users', {
    method: 'GET',
  });
  return res.users;
}

export async function adminCreateUserApi(payload: {
  username: string;
  password: string;
  displayName: string;
  subjectSpecialty?: string;
  nip?: string;
  schoolName?: string;
  role: UserRole;
}): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function adminUpdateUserApi(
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
): Promise<UserProfile> {
  const res = await apiFetch<{ user: UserProfile }>(
    `/api/admin/users/${encodeURIComponent(targetUid)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  return res.user;
}

export async function adminDeleteUserApi(targetUid: string): Promise<void> {
  await apiFetch(`/api/admin/users/${encodeURIComponent(targetUid)}`, {
    method: 'DELETE',
  });
}

/* Exams API */

export async function fetchUserExamsApi(): Promise<Exam[]> {
  const res = await apiFetch<{ exams: Exam[] }>('/api/exams', {
    method: 'GET',
  });
  return res.exams;
}

export async function fetchAllExamsForAdminApi(): Promise<Exam[]> {
  const res = await apiFetch<{ exams: Exam[] }>('/api/exams?scope=all', {
    method: 'GET',
  });
  return res.exams;
}

export async function createExamApi(exam: Partial<Exam>): Promise<Exam> {
  const res = await apiFetch<{ exam: Exam }>('/api/exams', {
    method: 'POST',
    body: JSON.stringify(exam),
  });
  return res.exam;
}

export async function updateExamApi(exam: Exam): Promise<Exam> {
  const res = await apiFetch<{ exam: Exam }>(
    `/api/exams/${encodeURIComponent(exam.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(exam),
    }
  );
  return res.exam;
}

export async function deleteExamApi(examId: string): Promise<void> {
  await apiFetch(`/api/exams/${encodeURIComponent(examId)}`, {
    method: 'DELETE',
  });
}

/* Submissions & Scan Media API */

export async function fetchExamSubmissionsApi(
  examId: string
): Promise<StudentSubmission[]> {
  const res = await apiFetch<{ submissions: StudentSubmission[] }>(
    `/api/exams/${encodeURIComponent(examId)}/submissions`,
    { method: 'GET' }
  );
  return res.submissions;
}

export async function fetchSubmissionMedia(submissionId: string): Promise<{
  enhancedImageUrl?: string;
  originalImageUrl?: string;
}> {
  try {
    return await apiFetch<{
      enhancedImageUrl?: string;
      originalImageUrl?: string;
    }>(`/api/submissions/${encodeURIComponent(submissionId)}/media`, {
      method: 'GET',
    });
  } catch {
    return {};
  }
}

export async function hydrateSubmissionsWithServerMedia(
  submissions: StudentSubmission[]
): Promise<StudentSubmission[]> {
  return Promise.all(
    submissions.map(async (sub) => {
      const media = await fetchSubmissionMedia(sub.id);
      if (!media.enhancedImageUrl && !media.originalImageUrl) {
        return sub;
      }
      const chosenVariant = sub.scanVariant || 'enhanced';
      const chosenPreview =
        chosenVariant === 'original'
          ? media.originalImageUrl || media.enhancedImageUrl
          : media.enhancedImageUrl || media.originalImageUrl;
      return {
        ...sub,
        scanVariant: chosenVariant,
        enhancedImageUrl: media.enhancedImageUrl,
        originalImageUrl: media.originalImageUrl,
        previewImageUrl: chosenPreview,
      };
    })
  );
}

export async function createSubmissionApi(
  submission: StudentSubmission
): Promise<StudentSubmission> {
  const res = await apiFetch<{ submission: StudentSubmission }>(
    `/api/exams/${encodeURIComponent(submission.examId)}/submissions`,
    {
      method: 'POST',
      body: JSON.stringify(submission),
    }
  );
  return {
    ...res.submission,
    enhancedImageUrl: submission.enhancedImageUrl,
    originalImageUrl: submission.originalImageUrl,
    previewImageUrl: submission.previewImageUrl,
  };
}

export async function updateSubmissionApi(
  submission: StudentSubmission
): Promise<StudentSubmission> {
  const res = await apiFetch<{ submission: StudentSubmission }>(
    `/api/submissions/${encodeURIComponent(submission.id)}`,
    {
      method: 'PUT',
      body: JSON.stringify(submission),
    }
  );
  return {
    ...res.submission,
    enhancedImageUrl: submission.enhancedImageUrl,
    originalImageUrl: submission.originalImageUrl,
    previewImageUrl: submission.previewImageUrl,
  };
}

export async function deleteSubmissionApi(submissionId: string): Promise<void> {
  await apiFetch(`/api/submissions/${encodeURIComponent(submissionId)}`, {
    method: 'DELETE',
  });
}

/* AI Grading & Answer Key Extraction API */

export async function gradeAnswerSheetApi(payload: {
  imageBase64: string;
  mimeType: string;
  exam: {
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
}): Promise<{
  studentName: string;
  studentIdNumber: string;
  className: string;
  aiSummary: string;
  answers: GradedAnswer[];
}> {
  return apiFetch('/api/grade-sheet', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function extractAnswerKeyApi(payload: {
  imageBase64: string;
  mimeType: string;
}): Promise<{
  title: string;
  subject: string;
  questions: ExamQuestion[];
}> {
  return apiFetch('/api/extract-key', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

/* Real-time Cross-Device WebSocket Sync Client */

export type RealtimeSyncEvent =
  | {
      type: 'connected';
      payload: { uid: string; activeDevicesForAccount: number };
      timestamp: number;
    }
  | {
      type: 'presence:update';
      payload: { activeDevicesForAccount: number };
      timestamp: number;
    }
  | {
      type: 'exam:created' | 'exam:updated';
      payload: { exam: Exam };
      timestamp: number;
    }
  | {
      type: 'exam:deleted';
      payload: { examId: string; ownerId: string };
      timestamp: number;
    }
  | {
      type: 'submission:created' | 'submission:updated';
      payload: { submission: StudentSubmission };
      timestamp: number;
    }
  | {
      type: 'submission:deleted';
      payload: { examId: string; submissionId: string; ownerId: string };
      timestamp: number;
    }
  | {
      type: 'user:created' | 'user:updated';
      payload: { user: UserProfile };
      timestamp: number;
    }
  | {
      type: 'user:deleted';
      payload: { uid: string };
      timestamp: number;
    };

let runtimeDeviceId: string | null = null;
function getClientDeviceId(): string {
  if (!runtimeDeviceId) {
    runtimeDeviceId = `dev_${Math.random().toString(36).slice(2, 10)}`;
  }
  return runtimeDeviceId;
}

export async function requestWsTicketApi(): Promise<string> {
  const res = await apiFetch<{ ticket: string }>('/api/auth/ws-ticket', {
    method: 'POST',
    body: JSON.stringify({ deviceId: getClientDeviceId() }),
  });
  return res.ticket;
}

export function createRealtimeSyncClient(options: {
  onEvent: (event: RealtimeSyncEvent) => void;
  onReconnected: () => void;
}) {
  let socket: WebSocket | null = null;
  let closedByClient = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  let backoffMs = 1000;
  let hasConnectedOnce = false;

  const clearTimers = () => {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (closedByClient || !inMemoryAuthToken) return;
    clearTimers();
    const delay = backoffMs;
    backoffMs = Math.min(12_000, Math.round(backoffMs * 1.7));
    reconnectTimer = setTimeout(() => {
      void connect();
    }, delay);
  };

  const connect = async () => {
    if (closedByClient || !inMemoryAuthToken) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      scheduleReconnect();
      return;
    }

    try {
      const ticket = await requestWsTicketApi();
      if (closedByClient || !inMemoryAuthToken) return;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}`;
      const ws = new WebSocket(wsUrl);
      socket = ws;

      ws.onopen = () => {
        backoffMs = 1000;
        if (hasConnectedOnce) {
          options.onReconnected();
        }
        hasConnectedOnce = true;

        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send('ping');
          }
        }, 20_000);
      };

      ws.onmessage = (msg) => {
        if (msg.data === 'pong') return;
        try {
          const parsed = JSON.parse(String(msg.data)) as RealtimeSyncEvent;
          if (parsed && typeof parsed.type === 'string') {
            options.onEvent(parsed);
          }
        } catch {
          // Ignore malformed server frame
        }
      };

      ws.onclose = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (!closedByClient) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      scheduleReconnect();
    }
  };

  void connect();

  return {
    reconnectNow: () => {
      if (closedByClient) return;
      if (socket && socket.readyState === WebSocket.OPEN) return;
      backoffMs = 1000;
      clearTimers();
      void connect();
    },
    disconnect: () => {
      closedByClient = true;
      clearTimers();
      if (socket) {
        try {
          socket.close();
        } catch {
          // Ignore close errors
        }
        socket = null;
      }
    },
  };
}

