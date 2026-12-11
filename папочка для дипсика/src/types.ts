export interface LessonVariant {
  subject: string;
  short: string;
  type: string | null;
  room: string | null;
  teacher: string | null;
  subgroup: number | null;
}

export interface LessonSlot {
  slot: number;
  start: string;
  end: string;
  variants: LessonVariant[];
}

export interface ScheduleDay {
  date: string;
  weekday: number;
  holiday: boolean;
  lessons: LessonSlot[];
}

export interface ScheduleWeek {
  start: string;
  days: ScheduleDay[];
}

export interface ScheduleResponse {
  group: { id: number; name: string };
  fetchedAt: string;
  weeks: ScheduleWeek[];
}

export interface GroupOption {
  id: number;
  name: string;
}

export type Theme = "dark" | "light";
