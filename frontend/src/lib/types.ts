export type Role = "learner" | "trainer" | "admin";

export interface User {
  id: number;
  full_name: string;
  phone: string | null;
  email: string | null;
  role: Role;
  region: string | null;
  school: string | null;
  subject: string | null;
  telegram_linked: boolean;
  points: number;
  is_active: boolean;
  created_at: string;
}

export interface CourseCard {
  id: number;
  title: string;
  slug: string;
  description: string;
  thumbnail_url: string | null;
  hours_count: number;
  pass_score: number;
  is_published: boolean;
  is_open: boolean;
  sequential: boolean;
  author_name: string | null;
  lessons_count: number;
  enrolled: boolean;
  progress_percent: number | null;
}

export interface LessonBrief {
  id: number;
  title: string;
  order_index: number;
  duration_sec: number;
  locked: boolean;
  completed: boolean;
  watch_percent: number;
  has_assignment: boolean;
  video_status: string;
}

export interface QuizBrief {
  id: number;
  title: string;
  is_final: boolean;
  locked: boolean;
  passed: boolean;
  best_score: number | null;
  attempts_used: number;
  max_attempts: number | null;
  time_limit_min: number | null;
  pass_score: number;
  questions_count: number;
}

export interface ModuleOut {
  id: number;
  title: string;
  order_index: number;
  lessons: LessonBrief[];
  quizzes: QuizBrief[];
}

export interface CourseDetail extends CourseCard {
  modules: ModuleOut[];
  final_quizzes: QuizBrief[];
  lessons_completed: number;
  next_lesson_id: number | null;
  certificate_id: number | null;
}

export interface Material {
  id: number;
  title: string;
  file_type: string;
  size_bytes: number;
  download_url: string | null;
}

export interface Progress {
  last_position_sec: number;
  watched_seconds: number;
  watch_percent: number;
  is_completed: boolean;
  completed_at: string | null;
}

export interface Assignment {
  id: number;
  lesson_id: number;
  file_name: string;
  comment: string | null;
  grade: number | null;
  feedback: string | null;
  status: "submitted" | "graded" | "returned";
  created_at: string;
  reviewed_at: string | null;
  download_url: string | null;
}

export interface LessonDetail {
  id: number;
  title: string;
  description: string;
  course_id: number;
  course_slug: string;
  course_title: string;
  module_id: number;
  module_title: string;
  duration_sec: number;
  min_watch_percent: number;
  video_status: string;
  hls_url: string | null;
  heartbeat_interval_sec: number;
  materials: Material[];
  progress: Progress;
  prev_lesson_id: number | null;
  next_lesson_id: number | null;
  next_locked: boolean;
  has_assignment: boolean;
  assignment_task: string | null;
  assignment_due_at: string | null;
  assignment: Assignment | null;
}

export interface HeartbeatOut extends Progress {
  accepted_seconds: number;
  just_completed: boolean;
  certificate_id: number | null;
}

export interface Certificate {
  id: number;
  serial_number: string;
  verify_uuid: string;
  verify_url: string;
  course_id: number;
  course_title: string;
  hours_count: number;
  final_score: number;
  issued_at: string;
  pdf_ready: boolean;
  status: "valid" | "revoked";
}

export interface Option {
  id: string;
  text: string;
}

export interface ServedQuestion {
  id: number;
  text: string;
  question_type: "single" | "multiple" | "matching";
  points: number;
  options: Option[];
  left?: Option[];
  right?: Option[];
}

export interface AttemptStart {
  attempt_id: number;
  quiz_id: number;
  quiz_title: string;
  started_at: string;
  deadline_at: string | null;
  server_time: string;
  attempts_used: number;
  max_attempts: number | null;
  questions: ServedQuestion[];
}

export type Answer = string | string[] | Record<string, string>;

export interface AttemptResult {
  attempt_id: number;
  score_percent: number;
  passed: boolean;
  pass_score: number;
  auto_finished: boolean;
  attempts_used: number;
  attempts_left: number | null;
  details: { question_id: number; correct: boolean; answer?: Answer; correct_answer?: Answer }[] | null;
  certificate_id: number | null;
}

export interface Notification {
  id: number;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}
