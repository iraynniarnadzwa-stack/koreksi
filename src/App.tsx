import { useEffect, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  ScanLine,
  BarChart3,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  KeyRound,
} from 'lucide-react';
import type {
  Exam,
  StudentSubmission,
  UserProfile,
  UserRole,
} from './types/exam';
import {
  adminCreateUserApi,
  adminDeleteUserApi,
  adminFetchUsers,
  adminUpdateUserApi,
  changeOwnPassword,
  clearAuthToken,
  createExamApi,
  createRealtimeSyncClient,
  createSubmissionApi,
  deleteExamApi,
  deleteSubmissionApi,
  fetchAllExamsForAdminApi,
  fetchExamSubmissionsApi,
  fetchSubmissionMedia,
  fetchUserExamsApi,
  hydrateSubmissionsWithServerMedia,
  updateExamApi,
  updateSubmissionApi,
  type RealtimeSyncEvent,
} from './lib/apiClient';
import {
  saveScanImagesLocal,
  deleteScanImagesLocal,
  hydrateSubmissionsWithScanImages,
  loadActiveExamIdForUser,
  saveActiveExamIdForUser,
  enqueuePendingMutation,
  listPendingMutations,
  removePendingMutation,
} from './lib/storage';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { SAMPLE_EXAM } from './lib/sampleData';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginPage } from './components/LoginPage';
import { ScannerPanel } from './components/ScannerPanel';
import { ExamKeyEditor } from './components/ExamKeyEditor';
import { GradebookAnalytics } from './components/GradebookAnalytics';
import { AdminPanel } from './components/AdminPanel';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';

type WorkspaceTab = 'keys' | 'scan' | 'analytics' | 'admin';

function AppContent() {
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('keys');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [exams, setExams] = useState<Exam[]>([]);
  const [activeExamId, setActiveExamId] = useState<string>('');
  const [submissionsByExam, setSubmissionsByExam] = useState<
    Record<string, StudentSubmission[]>
  >({});
  const [currentSubmission, setCurrentSubmission] =
    useState<StudentSubmission | null>(null);

  // Admin state
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);
  const [adminExams, setAdminExams] = useState<Exam[]>([]);
  const [isLoadingAdminData, setIsLoadingAdminData] = useState(false);

  // Change own password modal
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [nextPw, setNextPw] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Offline queue & Real-time cross-device sync
  const isOnline = useOnlineStatus();
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [isFlushingSync, setIsFlushingSync] = useState(false);

  const seededUserRef = useRef<string | null>(null);
  const submissionDebounceRef = useRef<
    Record<string, ReturnType<typeof setTimeout>>
  >({});
  const realtimeClientRef = useRef<ReturnType<typeof createRealtimeSyncClient> | null>(
    null
  );
  const activeExamIdRef = useRef(activeExamId);
  activeExamIdRef.current = activeExamId;
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const flushRunningRef = useRef(false);

  useEffect(() => {
    return () => {
      Object.values(submissionDebounceRef.current).forEach((t) =>
        clearTimeout(t)
      );
      realtimeClientRef.current?.disconnect();
    };
  }, []);

  const isOfflineNetworkFailure = (err: unknown): boolean => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    if (err instanceof TypeError) return true;
    if (
      err instanceof Error &&
      /failed to fetch|networkerror|load failed/i.test(err.message)
    ) {
      return true;
    }
    return false;
  };

  const hydrateExamSubmissions = async (examId: string) => {
    const rawSubs = await fetchExamSubmissionsApi(examId);
    const serverHydrated = await hydrateSubmissionsWithServerMedia(rawSubs);
    const localHydrated = await hydrateSubmissionsWithScanImages(rawSubs);
    return serverHydrated.map((srv, idx) =>
      srv.previewImageUrl ? srv : localHydrated[idx] || srv
    );
  };

  const refreshPendingCount = async (uid: string) => {
    const list = await listPendingMutations(uid);
    setPendingSyncCount(list.length);
  };

  const syncWorkspaceFromServer = async (currentUser: UserProfile) => {
    try {
      const userExams = await fetchUserExamsApi();
      setExams(userExams);

      const currentActive = activeExamIdRef.current;
      const chosenId =
        currentActive && userExams.some((e) => e.id === currentActive)
          ? currentActive
          : userExams[0]?.id || '';
      if (chosenId && chosenId !== currentActive) {
        setActiveExamId(chosenId);
      }

      if (chosenId) {
        const hydratedSubs = await hydrateExamSubmissions(chosenId);
        setSubmissionsByExam((prev) => ({ ...prev, [chosenId]: hydratedSubs }));
      }

      if (currentUser.role === 'admin') {
        const [allU, allE] = await Promise.all([
          adminFetchUsers(),
          fetchAllExamsForAdminApi(),
        ]);
        setAdminUsers(allU);
        setAdminExams(allE);
      }
    } catch {
      // Ignore transient refresh failure while reconnecting
    }
  };

  const flushPendingOutbox = async (currentUser: UserProfile) => {
    if (flushRunningRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    flushRunningRef.current = true;
    setIsFlushingSync(true);
    try {
      const queue = await listPendingMutations(currentUser.uid);
      if (queue.length === 0) {
        setPendingSyncCount(0);
        return;
      }

      for (const item of queue) {
        try {
          if (item.kind === 'exam:update') {
            await updateExamApi(item.payload);
          } else if (item.kind === 'submission:create') {
            await createSubmissionApi(item.payload);
          } else if (item.kind === 'submission:update') {
            await updateSubmissionApi(item.payload);
          } else if (item.kind === 'submission:delete') {
            await deleteSubmissionApi(item.payload.submissionId);
          }
          await removePendingMutation(item.id);
        } catch (err) {
          if (isOfflineNetworkFailure(err)) {
            break;
          }
          // Non-network validation/conflict error: discard stale item so queue never stalls
          await removePendingMutation(item.id);
        }
      }

      await refreshPendingCount(currentUser.uid);
      await syncWorkspaceFromServer(currentUser);
    } finally {
      flushRunningRef.current = false;
      setIsFlushingSync(false);
    }
  };

  // Load workspace data once logged in
  useEffect(() => {
    if (!userProfile || userProfile.status !== 'active') return;
    let cancelled = false;

    async function loadWorkspace() {
      setIsLoadingData(true);
      try {
        let userExams = await fetchUserExamsApi();

        // Starter exam template if teacher/user has no exams yet
        if (
          userExams.length === 0 &&
          seededUserRef.current !== userProfile!.uid
        ) {
          seededUserRef.current = userProfile!.uid;
          const starterId = `exam_${userProfile!.uid
            .replace(/[^a-zA-Z0-9_\-]/g, '')
            .slice(0, 12)}_awal`;
          const created = await createExamApi({
            ...SAMPLE_EXAM,
            id: starterId,
            ownerId: userProfile!.uid,
            subject: userProfile!.subjectSpecialty || SAMPLE_EXAM.subject,
            teacherName: userProfile!.displayName || SAMPLE_EXAM.teacherName,
            schoolName: userProfile!.schoolName || SAMPLE_EXAM.schoolName,
          });
          userExams = [created];
        }

        if (cancelled) return;
        setExams(userExams);

        const savedActiveId = await loadActiveExamIdForUser(userProfile!.uid);
        const chosenId =
          savedActiveId && userExams.some((e) => e.id === savedActiveId)
            ? savedActiveId
            : userExams[0]?.id || '';
        setActiveExamId(chosenId);

        if (chosenId) {
          const hydratedSubs = await hydrateExamSubmissions(chosenId);
          if (!cancelled) {
            setSubmissionsByExam((prev) => ({ ...prev, [chosenId]: hydratedSubs }));
          }
        }

        if (userProfile!.role === 'admin') {
          setIsLoadingAdminData(true);
          try {
            const [allU, allE] = await Promise.all([
              adminFetchUsers(),
              fetchAllExamsForAdminApi(),
            ]);
            if (!cancelled) {
              setAdminUsers(allU);
              setAdminExams(allE);
            }
          } finally {
            if (!cancelled) setIsLoadingAdminData(false);
          }
        }
        await refreshPendingCount(userProfile!.uid);
        if (!cancelled && navigator.onLine) {
          await flushPendingOutbox(userProfile!);
        }
      } finally {
        if (!cancelled) setIsLoadingData(false);
      }
    }

    loadWorkspace();
    return () => {
      cancelled = true;
    };
  }, [userProfile?.uid, userProfile?.status, userProfile?.role]);

  // Real-time WebSocket subscription for instant cross-device sync
  useEffect(() => {
    if (!userProfile || userProfile.status !== 'active') {
      realtimeClientRef.current?.disconnect();
      realtimeClientRef.current = null;
      return;
    }

    const hydrateRemoteMedia = async (submission: StudentSubmission) => {
      const media = await fetchSubmissionMedia(submission.id);
      if (!media.enhancedImageUrl && !media.originalImageUrl) return;
      const chosenVariant = submission.scanVariant || 'enhanced';
      const chosenPreview =
        chosenVariant === 'original'
          ? media.originalImageUrl || media.enhancedImageUrl
          : media.enhancedImageUrl || media.originalImageUrl;

      setSubmissionsByExam((prev) => ({
        ...prev,
        [submission.examId]: (prev[submission.examId] || []).map((s) =>
          s.id === submission.id
            ? {
                ...s,
                enhancedImageUrl: media.enhancedImageUrl,
                originalImageUrl: media.originalImageUrl,
                previewImageUrl: chosenPreview,
              }
            : s
        ),
      }));
      setCurrentSubmission((prev) =>
        prev?.id === submission.id
          ? {
              ...prev,
              enhancedImageUrl: media.enhancedImageUrl,
              originalImageUrl: media.originalImageUrl,
              previewImageUrl: chosenPreview,
            }
          : prev
      );
    };

    const handleRealtimeEvent = (event: RealtimeSyncEvent) => {
      const me = userProfileRef.current;
      if (!me) return;

      if (event.type === 'exam:created' || event.type === 'exam:updated') {
        const incoming = event.payload.exam;
        if (incoming.ownerId === me.uid) {
          setExams((prev) => {
            const exists = prev.some((e) => e.id === incoming.id);
            return exists
              ? prev.map((e) => (e.id === incoming.id ? incoming : e))
              : [incoming, ...prev];
          });
        } else {
          setExams((prev) =>
            prev.some((e) => e.id === incoming.id)
              ? prev.map((e) => (e.id === incoming.id ? incoming : e))
              : prev
          );
        }
        if (me.role === 'admin') {
          setAdminExams((prev) => {
            const exists = prev.some((e) => e.id === incoming.id);
            return exists
              ? prev.map((e) => (e.id === incoming.id ? incoming : e))
              : [incoming, ...prev];
          });
        }
        return;
      }

      if (event.type === 'exam:deleted') {
        const { examId } = event.payload;
        setExams((prev) => {
          const remaining = prev.filter((e) => e.id !== examId);
          if (activeExamIdRef.current === examId) {
            setActiveExamId(remaining[0]?.id || '');
            setCurrentSubmission(null);
          }
          return remaining;
        });
        setAdminExams((prev) => prev.filter((e) => e.id !== examId));
        setSubmissionsByExam((prev) => {
          const next = { ...prev };
          delete next[examId];
          return next;
        });
        return;
      }

      if (
        event.type === 'submission:created' ||
        event.type === 'submission:updated'
      ) {
        const incoming = event.payload.submission;
        let needsRemoteMedia = false;

        setSubmissionsByExam((prev) => {
          const list = prev[incoming.examId];
          if (!list && activeExamIdRef.current !== incoming.examId) {
            return prev;
          }
          const currentList = list || [];
          const existing = currentList.find((s) => s.id === incoming.id);
          const merged: StudentSubmission = existing
            ? {
                ...incoming,
                enhancedImageUrl: existing.enhancedImageUrl,
                originalImageUrl: existing.originalImageUrl,
                previewImageUrl:
                  incoming.scanVariant === 'original'
                    ? existing.originalImageUrl || existing.previewImageUrl
                    : existing.enhancedImageUrl || existing.previewImageUrl,
              }
            : incoming;

          if (!merged.previewImageUrl) {
            needsRemoteMedia = true;
          }

          return {
            ...prev,
            [incoming.examId]: existing
              ? currentList.map((s) => (s.id === incoming.id ? merged : s))
              : [merged, ...currentList],
          };
        });

        setCurrentSubmission((prev) => {
          if (!prev || prev.id !== incoming.id) return prev;
          return {
            ...incoming,
            enhancedImageUrl: prev.enhancedImageUrl,
            originalImageUrl: prev.originalImageUrl,
            previewImageUrl:
              incoming.scanVariant === 'original'
                ? prev.originalImageUrl || prev.previewImageUrl
                : prev.enhancedImageUrl || prev.previewImageUrl,
          };
        });

        if (needsRemoteMedia) {
          void hydrateRemoteMedia(incoming);
        }
        return;
      }

      if (event.type === 'submission:deleted') {
        const { examId, submissionId } = event.payload;
        void deleteScanImagesLocal(submissionId);
        setSubmissionsByExam((prev) => ({
          ...prev,
          [examId]: (prev[examId] || []).filter((s) => s.id !== submissionId),
        }));
        setCurrentSubmission((prev) => (prev?.id === submissionId ? null : prev));
        return;
      }

      if (event.type === 'user:created' || event.type === 'user:updated') {
        const incomingUser = event.payload.user;
        if (incomingUser.uid === me.uid) {
          if (incomingUser.status === 'suspended') {
            handleSignOut();
            return;
          }
          setUserProfile(incomingUser);
        }
        if (me.role === 'admin') {
          setAdminUsers((prev) => {
            const exists = prev.some((u) => u.uid === incomingUser.uid);
            const next = exists
              ? prev.map((u) => (u.uid === incomingUser.uid ? incomingUser : u))
              : [...prev, incomingUser];
            return next.sort((a, b) =>
              a.displayName.localeCompare(b.displayName, 'id')
            );
          });
        }
        return;
      }

      if (event.type === 'user:deleted') {
        if (event.payload.uid === me.uid) {
          handleSignOut();
          return;
        }
        if (me.role === 'admin') {
          setAdminUsers((prev) =>
            prev.filter((u) => u.uid !== event.payload.uid)
          );
        }
      }
    };

    const client = createRealtimeSyncClient({
      onEvent: handleRealtimeEvent,
      onReconnected: () => {
        const me = userProfileRef.current;
        if (me) {
          void flushPendingOutbox(me).then(() => syncWorkspaceFromServer(me));
        }
      },
    });
    realtimeClientRef.current = client;

    return () => {
      client.disconnect();
      realtimeClientRef.current = null;
    };
  }, [userProfile?.uid, userProfile?.status, userProfile?.role]);

  // Flush pending offline changes and reconnect WebSocket immediately when back online
  useEffect(() => {
    if (!isOnline || !userProfile || userProfile.status !== 'active') return;
    realtimeClientRef.current?.reconnectNow();
    void flushPendingOutbox(userProfile);
  }, [isOnline, userProfile?.uid, userProfile?.status]);

  const handleRefreshAdminData = async () => {
    if (!userProfile || userProfile.role !== 'admin') return;
    setIsLoadingAdminData(true);
    try {
      const [allU, allE] = await Promise.all([
        adminFetchUsers(),
        fetchAllExamsForAdminApi(),
      ]);
      setAdminUsers(allU);
      setAdminExams(allE);
    } finally {
      setIsLoadingAdminData(false);
    }
  };

  const handleSelectExam = async (examId: string) => {
    if (!userProfile) return;
    setActiveExamId(examId);
    setCurrentSubmission(null);
    await saveActiveExamIdForUser(userProfile.uid, examId);
    if (!submissionsByExam[examId]) {
      const hydrated = await hydrateExamSubmissions(examId);
      setSubmissionsByExam((prev) => ({ ...prev, [examId]: hydrated }));
    }
  };

  const handleSaveExam = async (examToSave: Exam, isNew = false) => {
    if (!userProfile) return;
    setIsSaving(true);
    try {
      if (isNew) {
        const saved = await createExamApi({
          ...examToSave,
          ownerId: examToSave.ownerId || userProfile.uid,
        });
        setExams((prev) => [saved, ...prev]);
        setActiveExamId(saved.id);
        await saveActiveExamIdForUser(userProfile.uid, saved.id);
        if (userProfile.role === 'admin') {
          setAdminExams((prev) => [saved, ...prev]);
        }
      } else {
        setExams((prev) =>
          prev.map((ex) => (ex.id === examToSave.id ? examToSave : ex))
        );
        if (userProfile.role === 'admin') {
          setAdminExams((prev) =>
            prev.map((ex) => (ex.id === examToSave.id ? examToSave : ex))
          );
        }
        try {
          const saved = await updateExamApi(examToSave);
          setExams((prev) =>
            prev.map((ex) => (ex.id === saved.id ? saved : ex))
          );
          if (userProfile.role === 'admin') {
            setAdminExams((prev) =>
              prev.map((ex) => (ex.id === saved.id ? saved : ex))
            );
          }
        } catch (err) {
          if (isOfflineNetworkFailure(err)) {
            await enqueuePendingMutation({
              id: `exam_update_${examToSave.id}`,
              userUid: userProfile.uid,
              kind: 'exam:update',
              entityId: examToSave.id,
              payload: examToSave,
              createdAt: Date.now(),
            });
            await refreshPendingCount(userProfile.uid);
          } else {
            throw err;
          }
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleAdminSaveExam = async (
    examToSave: Exam,
    isNew = false
  ): Promise<Exam> => {
    if (!userProfile || userProfile.role !== 'admin') {
      throw new Error('Hanya Admin yang dapat mengimpor kunci ujian.');
    }
    setIsSaving(true);
    try {
      if (isNew) {
        const saved = await createExamApi({
          ...examToSave,
          ownerId: examToSave.ownerId || userProfile.uid,
        });
        setAdminExams((prev) => [saved, ...prev]);
        if (saved.ownerId === userProfile.uid) {
          setExams((prev) => [saved, ...prev]);
        }
        return saved;
      } else {
        const saved = await updateExamApi(examToSave);
        setAdminExams((prev) =>
          prev.map((ex) => (ex.id === saved.id ? saved : ex))
        );
        setExams((prev) =>
          prev.map((ex) => (ex.id === saved.id ? saved : ex))
        );
        return saved;
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    if (!userProfile) return;
    if (exams.length <= 1 && userProfile.role !== 'admin') return;
    setIsSaving(true);
    try {
      await deleteExamApi(examId);
      const remaining = exams.filter((e) => e.id !== examId);
      setExams(remaining);
      setAdminExams((prev) => prev.filter((e) => e.id !== examId));
      if (activeExamId === examId) {
        const nextId = remaining[0]?.id || '';
        setActiveExamId(nextId);
        if (nextId) {
          await saveActiveExamIdForUser(userProfile.uid, nextId);
        }
        setCurrentSubmission(null);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmissionCreated = async (newSub: StudentSubmission) => {
    const me = userProfileRef.current;
    setIsSaving(true);
    try {
      if (
        newSub.enhancedImageUrl ||
        newSub.originalImageUrl ||
        newSub.previewImageUrl
      ) {
        await saveScanImagesLocal({
          submissionId: newSub.id,
          scanVariant: newSub.scanVariant || 'enhanced',
          enhancedImageUrl:
            newSub.enhancedImageUrl || newSub.previewImageUrl || '',
          originalImageUrl:
            newSub.originalImageUrl || newSub.previewImageUrl || '',
          previewImageUrl: newSub.previewImageUrl || '',
          updatedAt: Date.now(),
        });
      }

      try {
        const saved = await createSubmissionApi(newSub);
        setSubmissionsByExam((prev) => {
          const list = prev[saved.examId] || [];
          const exists = list.some((s) => s.id === saved.id);
          return {
            ...prev,
            [saved.examId]: exists
              ? list.map((s) => (s.id === saved.id ? saved : s))
              : [saved, ...list],
          };
        });
      } catch (err) {
        if (me && isOfflineNetworkFailure(err)) {
          setSubmissionsByExam((prev) => ({
            ...prev,
            [newSub.examId]: [newSub, ...(prev[newSub.examId] || [])],
          }));
          await enqueuePendingMutation({
            id: `sub_create_${newSub.id}`,
            userUid: me.uid,
            kind: 'submission:create',
            entityId: newSub.id,
            payload: newSub,
            createdAt: Date.now(),
          });
          await refreshPendingCount(me.uid);
        } else {
          throw err;
        }
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmissionUpdated = async (updated: StudentSubmission) => {
    setSubmissionsByExam((prev) => ({
      ...prev,
      [updated.examId]: (prev[updated.examId] || []).map((s) =>
        s.id === updated.id ? updated : s
      ),
    }));
    if (currentSubmission?.id === updated.id) {
      setCurrentSubmission(updated);
    }

    if (
      updated.enhancedImageUrl ||
      updated.originalImageUrl ||
      updated.previewImageUrl
    ) {
      await saveScanImagesLocal({
        submissionId: updated.id,
        scanVariant: updated.scanVariant || 'enhanced',
        enhancedImageUrl:
          updated.enhancedImageUrl || updated.previewImageUrl || '',
        originalImageUrl:
          updated.originalImageUrl || updated.previewImageUrl || '',
        previewImageUrl: updated.previewImageUrl || '',
        updatedAt: Date.now(),
      });
    }

    const existingTimer = submissionDebounceRef.current[updated.id];
    if (existingTimer) clearTimeout(existingTimer);

    submissionDebounceRef.current[updated.id] = setTimeout(async () => {
      const me = userProfileRef.current;
      setIsSaving(true);
      try {
        await updateSubmissionApi(updated);
      } catch (err) {
        if (me && isOfflineNetworkFailure(err)) {
          await enqueuePendingMutation({
            id: `sub_update_${updated.id}`,
            userUid: me.uid,
            kind: 'submission:update',
            entityId: updated.id,
            payload: updated,
            createdAt: Date.now(),
          });
          await refreshPendingCount(me.uid);
        }
      } finally {
        setIsSaving(false);
      }
    }, 650);
  };

  const handleDeleteSubmission = async (
    examId: string,
    submissionId: string
  ) => {
    const me = userProfileRef.current;
    try {
      await deleteSubmissionApi(submissionId);
    } catch (err) {
      if (me && isOfflineNetworkFailure(err)) {
        await enqueuePendingMutation({
          id: `sub_delete_${submissionId}`,
          userUid: me.uid,
          kind: 'submission:delete',
          entityId: submissionId,
          payload: { examId, submissionId },
          createdAt: Date.now(),
        });
        await refreshPendingCount(me.uid);
      } else {
        throw err;
      }
    }
    await deleteScanImagesLocal(submissionId);
    setSubmissionsByExam((prev) => ({
      ...prev,
      [examId]: (prev[examId] || []).filter((s) => s.id !== submissionId),
    }));
    if (currentSubmission?.id === submissionId) {
      setCurrentSubmission(null);
    }
  };

  const handleAdminCreateUser = async (payload: {
    username: string;
    password: string;
    displayName: string;
    subjectSpecialty?: string;
    nip?: string;
    schoolName?: string;
    role: UserRole;
  }) => {
    const created = await adminCreateUserApi(payload);
    setAdminUsers((prev) =>
      [...prev, created].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, 'id')
      )
    );
  };

  const handleAdminUpdateUserAccess = async (
    targetUid: string,
    patch: Partial<
      Pick<UserProfile, 'displayName' | 'subjectSpecialty' | 'role' | 'status'> & {
        newPassword?: string;
      }
    >
  ) => {
    setIsSaving(true);
    try {
      const updated = await adminUpdateUserApi(targetUid, patch);
      setAdminUsers((prev) =>
        prev.map((u) => (u.uid === targetUid ? updated : u))
      );
      if (userProfile?.uid === targetUid) {
        setUserProfile(updated);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleAdminDeleteUser = async (targetUid: string) => {
    await adminDeleteUserApi(targetUid);
    setAdminUsers((prev) => prev.filter((u) => u.uid !== targetUid));
  };

  const handleOpenExamFromAdmin = async (
    exam: Exam,
    tab: 'keys' | 'scan' | 'analytics'
  ) => {
    setExams((prev) => {
      if (prev.some((e) => e.id === exam.id)) {
        return prev.map((e) => (e.id === exam.id ? exam : e));
      }
      return [exam, ...prev];
    });
    await handleSelectExam(exam.id);
    setActiveTab(tab);
  };

  const handleSignOut = () => {
    Object.values(submissionDebounceRef.current).forEach((t) =>
      clearTimeout(t)
    );
    submissionDebounceRef.current = {};
    realtimeClientRef.current?.disconnect();
    realtimeClientRef.current = null;
    clearAuthToken();
    seededUserRef.current = null;
    setUserProfile(null);
    setExams([]);
    setAdminUsers([]);
    setAdminExams([]);
    setSubmissionsByExam({});
    setCurrentSubmission(null);
    setActiveExamId('');
    setActiveTab('keys');
    setPendingSyncCount(0);
  };

  const handleChangeOwnPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    try {
      const res = await changeOwnPassword(currentPw, nextPw);
      setUserProfile(res.user);
      setCurrentPw('');
      setNextPw('');
      setPwSuccess('Password berhasil diperbarui.');
      setTimeout(() => {
        setShowChangePassword(false);
        setPwSuccess('');
      }, 1500);
    } catch (err: unknown) {
      setPwError(
        err instanceof Error ? err.message : 'Gagal memperbarui password.'
      );
    }
  };

  // Show simple Username + Password login when unauthenticated
  if (!userProfile || userProfile.status === 'suspended') {
    return (
      <LoginPage
        onLoginSuccess={(profile) => {
          setActiveTab(profile.role === 'admin' ? 'admin' : 'keys');
          setUserProfile(profile);
        }}
      />
    );
  }

  const activeExam =
    exams.find((e) => e.id === activeExamId) || exams[0] || SAMPLE_EXAM;
  const activeSubmissions = submissionsByExam[activeExam.id] || [];
  const isEditingOtherTeacherExam =
    userProfile.role === 'admin' && activeExam.ownerId !== userProfile.uid;
  const activeExamOwner = adminUsers.find((u) => u.uid === activeExam.ownerId);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    sublabel: string;
    icon: typeof SlidersHorizontal;
  }> = [
    {
      id: 'keys',
      label: 'Pengaturan & Kunci',
      sublabel: 'Biodata, bobot & kunci soal',
      icon: SlidersHorizontal,
    },
    {
      id: 'scan',
      label: 'Scan Lembar Jawab',
      sublabel: 'Pindai & koreksi otomatis',
      icon: ScanLine,
    },
    {
      id: 'analytics',
      label: 'Rekap & Ekspor',
      sublabel: 'Nilai siswa, Excel & PDF',
      icon: BarChart3,
    },
  ];

  if (userProfile.role === 'admin') {
    navItems.push({
      id: 'admin',
      label: 'Panel Admin',
      sublabel: 'Semua guru mapel & nilai',
      icon: ShieldCheck,
    });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Mobile Header Toggle */}
      <div className="lg:hidden bg-white border-b border-slate-200 px-4 h-14 flex items-center justify-between sticky top-0 z-30">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          KorektorAI
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          className="p-2 text-slate-700 hover:bg-slate-100 rounded-lg"
          aria-label="Buka menu navigasi"
        >
          {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Left Sidebar Navigation */}
      <aside
        className={`${
          mobileMenuOpen ? 'block' : 'hidden'
        } lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 lg:sticky lg:top-0 lg:h-screen z-20`}
      >
        <div className="hidden lg:flex items-center justify-between h-16 px-6 border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('keys')}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap"
          >
            KorektorAI
          </button>
          <span className="text-[11px] font-semibold text-sky-700">
            {userProfile.role === 'admin' ? 'ADMIN' : 'GURU'}
          </span>
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item, idx) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isAdminItem = item.id === 'admin';
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-start gap-3 px-3.5 py-3 rounded-xl text-left transition-colors ${
                  isAdminItem ? 'mt-3' : ''
                } ${
                  isActive
                    ? isAdminItem
                      ? 'bg-slate-900 text-white border border-slate-900'
                      : 'bg-sky-50 text-sky-900 border border-sky-200'
                    : isAdminItem
                      ? 'text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    isActive
                      ? isAdminItem
                        ? 'text-sky-400'
                        : 'text-sky-600'
                      : 'text-slate-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-tight truncate">
                    {idx + 1}. {item.label}
                  </div>
                  <div
                    className={`text-[11px] mt-0.5 truncate ${
                      isActive && isAdminItem ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {item.sublabel}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Synced Active Exam Summary + Signed-In User Account */}
        <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/70">
          {exams.length > 0 && (
            <div className="space-y-1 pb-3 border-b border-slate-200">
              <div className="text-[11px] font-medium text-slate-500">
                Paket Ujian Aktif
              </div>
              <div className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">
                {activeExam.title}
              </div>
              <div className="text-[11px] text-slate-600 space-y-0.5">
                <div>Mapel: {activeExam.subject}</div>
                <div>
                  Kelas {activeExam.gradeLevel} ({activeExam.className})
                </div>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 truncate">
                  {userProfile.displayName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  @{userProfile.username} ·{' '}
                  {userProfile.role === 'admin'
                    ? 'Admin'
                    : userProfile.subjectSpecialty || 'Guru'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title="Keluar dari akun"
              >
                <LogOut className="w-3.5 h-3.5 text-slate-500" />
                Keluar
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowChangePassword(true);
                setPwError('');
                setPwSuccess('');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-md transition-colors"
            >
              <KeyRound className="w-3 h-3" />
              Ganti Password
            </button>

            <PWAInstallButton variant="sidebar" />
          </div>
        </div>
      </aside>

      {/* Change Password Modal */}
      {showChangePassword && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleChangeOwnPasswordSubmit}
            className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-lg"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-semibold text-slate-900">
                Ganti Password Akun
              </h3>
              <button
                type="button"
                onClick={() => setShowChangePassword(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password Saat Ini
              </label>
              <input
                type="password"
                required
                value={currentPw}
                onChange={(e) => setCurrentPw(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Password Baru (Min. 6 karakter)
              </label>
              <input
                type="password"
                required
                minLength={6}
                value={nextPw}
                onChange={(e) => setNextPw(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-sky-600"
              />
            </div>

            {pwError && (
              <div className="p-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {pwError}
              </div>
            )}
            {pwSuccess && (
              <div className="p-2.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg">
                {pwSuccess}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowChangePassword(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-600"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg"
              >
                Simpan Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6">
        <div className="max-w-6xl mx-auto space-y-4">
          <OfflineIndicator
            isOnline={isOnline}
            pendingSyncCount={pendingSyncCount}
            isFlushingSync={isFlushingSync}
          />
          {isEditingOtherTeacherExam && activeTab !== 'admin' && (
            <div className="bg-slate-900 text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span>
                Mode Supervisi Admin: Sedang membuka paket ujian milik{' '}
                <strong>
                  {activeExamOwner?.displayName || activeExam.teacherName}
                </strong>{' '}
                ({activeExam.subject})
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="text-sky-300 hover:text-white font-medium underline whitespace-nowrap"
              >
                Kembali ke Panel Admin
              </button>
            </div>
          )}

          {isLoadingData ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
              Memuat pengaturan mapel dan data ujian...
            </div>
          ) : activeTab === 'admin' && userProfile.role === 'admin' ? (
            <AdminPanel
              currentAdmin={userProfile}
              users={adminUsers}
              allExams={adminExams}
              isLoadingAdminData={isLoadingAdminData}
              onRefreshAdminData={handleRefreshAdminData}
              onCreateUser={handleAdminCreateUser}
              onUpdateUserAccess={handleAdminUpdateUserAccess}
              onDeleteUser={handleAdminDeleteUser}
              onOpenExamInWorkspace={handleOpenExamFromAdmin}
              onSaveExamAdmin={handleAdminSaveExam}
              onDeleteExamAdmin={handleDeleteExam}
              onUpdateSubmissionAdmin={handleSubmissionUpdated}
              onDeleteSubmissionAdmin={handleDeleteSubmission}
              isSaving={isSaving}
            />
          ) : activeTab === 'keys' ? (
            <ExamKeyEditor
              exams={exams}
              activeExam={activeExam}
              currentUserUid={userProfile.uid}
              defaultTeacherName={userProfile.displayName}
              defaultSubject={userProfile.subjectSpecialty}
              defaultSchoolName={userProfile.schoolName}
              onSelectExam={handleSelectExam}
              onSaveExam={handleSaveExam}
              onDeleteExam={handleDeleteExam}
              onProceedToScan={() => setActiveTab('scan')}
              isSaving={isSaving}
            />
          ) : activeTab === 'scan' ? (
            <ScannerPanel
              exams={exams}
              activeExam={activeExam}
              onSelectExam={handleSelectExam}
              onGoToSetup={() => setActiveTab('keys')}
              onSubmissionCreated={handleSubmissionCreated}
              onSubmissionUpdated={handleSubmissionUpdated}
              currentSubmission={currentSubmission}
              onSelectCurrentSubmission={setCurrentSubmission}
              isSaving={isSaving}
            />
          ) : (
            <GradebookAnalytics
              exams={exams}
              activeExam={activeExam}
              onSelectExam={handleSelectExam}
              submissions={activeSubmissions}
              onUpdateSubmission={handleSubmissionUpdated}
              onDeleteSubmission={(submissionId) =>
                handleDeleteSubmission(activeExam.id, submissionId)
              }
              isSaving={isSaving}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
