export type QuestionType = 'multiple_choice' | 'matching' | 'essay';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type GradeLevel = '10' | '11' | '12';

export type UserRole = 'admin' | 'teacher';

export type UserStatus = 'active' | 'suspended';

export interface UserProfile {
  uid: string;
  username: string;
  email?: string;
  displayName: string;
  subjectSpecialty: string;
  nip: string;
  schoolName: string;
  role: UserRole;
  status: UserStatus;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamQuestion {
  id: string;
  number: number;
  type: QuestionType;
  prompt: string;
  maxScore: number;
  correctAnswer: string;
  matchingLeft?: string;
  rubricNotes?: string;
}

export interface Exam {
  id: string;
  ownerId: string;
  title: string;
  subject: string;
  teacherName: string;
  gradeLevel: GradeLevel;
  className: string;
  schoolName: string;
  passingScore: number;
  mcOptionsCount: 4 | 5;
  matchingOptionsCount: number;
  questions: ExamQuestion[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GradedAnswer {
  questionId: string;
  number: number;
  type: QuestionType;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  aiScore: number;
  score: number;
  maxScore: number;
  aiConfidence: ConfidenceLevel;
  aiReason: string;
  isManuallyEdited: boolean;
  teacherNote: string;
}

export interface StudentSubmission {
  id: string;
  ownerId: string;
  examId: string;
  studentName: string;
  studentIdNumber: string;
  className: string;
  status: 'graded' | 'reviewed';
  aiSummary: string;
  mcScore: number;
  mcMaxScore: number;
  matchingScore: number;
  matchingMaxScore: number;
  essayScore: number;
  essayMaxScore: number;
  totalScore: number;
  maxTotalScore: number;
  percentage: number;
  passed: boolean;
  manualOverrideCount: number;
  answers: GradedAnswer[];
  createdAt?: unknown;
  updatedAt?: unknown;
  scanVariant?: 'enhanced' | 'original';
  enhancedImageUrl?: string;
  originalImageUrl?: string;
  previewImageUrl?: string;
}
