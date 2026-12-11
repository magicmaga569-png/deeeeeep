export type LessonKind = "lecture" | "practice" | "lab" | "exam" | "credit" | "pe" | "other";

interface TypeInfo {
  label: string;
  kind: LessonKind;
}

const TYPES: Record<string, TypeInfo> = {
  Лекц: { label: "Лекция", kind: "lecture" },
  Сем: { label: "Практика", kind: "practice" },
  Пр: { label: "Практика", kind: "practice" },
  Лаб: { label: "Лабораторная", kind: "lab" },
  ЭКЗАМЕН: { label: "Экзамен", kind: "exam" },
  ЗАЧЕТ: { label: "Зачёт", kind: "credit" },
  "ДИФ.ЗАЧ": { label: "Диф. зачёт", kind: "credit" },
  ФК: { label: "Физкультура", kind: "pe" },
};

export function describeType(raw: string | null): TypeInfo {
  if (!raw) return { label: "Занятие", kind: "other" };
  const normalized = raw.trim();
  if (TYPES[normalized]) return TYPES[normalized];
  const upper = normalized.toUpperCase();
  const found = Object.keys(TYPES).find((key) => key.toUpperCase() === upper);
  return found ? TYPES[found] : { label: normalized, kind: "other" };
}
