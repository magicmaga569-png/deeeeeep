import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGroups, fetchSchedule } from "./api";
import {
  CalendarIcon,
  ChevronIcon,
  CoffeeIcon,
  MoonIcon,
  PinIcon,
  SunIcon,
  UserIcon,
} from "./components/Icons";
import { describeType } from "./lib/lesson";
import {
  WEEKDAYS_FULL,
  WEEKDAYS_SHORT,
  formatDayMonth,
  formatTime,
  formatWeekRange,
  minutesOf,
  mondayIso,
  nowMinutes,
  parseIso,
  toIso,
  weekdayIndex,
} from "./lib/date";
import { getTelegram, initTelegram, loadTelegramScript, syncTelegramTheme } from "./telegram";
import type { GroupOption, LessonSlot, ScheduleResponse, Theme } from "./types";

const GROUP_STORAGE = "schedule.groupId";
const THEME_STORAGE = "schedule.theme";
const SUBGROUP_STORAGE = "schedule.subgroup";
const DEFAULT_GROUP = 210;

const SUBGROUP_OPTIONS: Array<{ value: 0 | 1 | 2; label: string; title: string }> = [
  { value: 0, label: "Все", title: "Все подгруппы" },
  { value: 1, label: "*", title: "Первая подгруппа" },
  { value: 2, label: "**", title: "Вторая подгруппа" },
];

function readStoredGroup(): number {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = Number(params.get("group"));
  if (Number.isFinite(fromUrl) && fromUrl > 0) return fromUrl;
  const stored = Number(localStorage.getItem(GROUP_STORAGE));
  return Number.isFinite(stored) && stored > 0 ? stored : DEFAULT_GROUP;
}

function readSubgroup(): 0 | 1 | 2 {
  const fromUrl = Number(new URLSearchParams(window.location.search).get("subgroup"));
  if (fromUrl === 1 || fromUrl === 2) return fromUrl;
  const stored = Number(localStorage.getItem(SUBGROUP_STORAGE));
  return stored === 1 || stored === 2 ? stored : 0;
}

function readDay(): number {
  const fromUrl = Number(new URLSearchParams(window.location.search).get("day"));
  if (Number.isInteger(fromUrl) && fromUrl >= 0 && fromUrl <= 6) return fromUrl;
  return weekdayIndex(new Date());
}

function initialTheme(): Theme {
  const fromUrl = new URLSearchParams(window.location.search).get("theme");
  if (fromUrl === "dark" || fromUrl === "light") return fromUrl;
  const stored = localStorage.getItem(THEME_STORAGE);
  if (stored === "dark" || stored === "light") return stored;
  const telegram = getTelegram();
  if (telegram?.colorScheme) return telegram.colorScheme;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [groupId, setGroupId] = useState<number>(readStoredGroup);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [schedule, setSchedule] = useState<ScheduleResponse | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [weekMode, setWeekMode] = useState<"current" | "next">("current");
  const [day, setDay] = useState<number>(readDay);
  const [subgroup, setSubgroup] = useState<0 | 1 | 2>(readSubgroup);
  const [now, setNow] = useState(() => new Date());
  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");

  const [reloadKey, setReloadKey] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const dayTabsRef = useRef<Array<HTMLButtonElement | null>>([]);

  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    loadTelegramScript().then(() => {
      if (cancelled) return;
      const tg = initTelegram();
      if (!tg) return;
      syncTelegramTheme(tg, themeRef.current);
      const handler = () => setTheme(tg.colorScheme ?? "dark");
      tg.onEvent?.("themeChanged", handler);
      cleanup = () => tg.offEvent?.("themeChanged", handler);
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  useEffect(() => {
    syncTelegramTheme(getTelegram(), theme);
    const root = document.documentElement;
    root.dataset.theme = theme;
    localStorage.setItem(THEME_STORAGE, theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0b0c0f" : "#f6f3ec");
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();
    fetchGroups(controller.signal)
      .then(setGroups)
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  useEffect(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("loading");
    setError(null);

    fetchSchedule(groupId, controller.signal)
      .then((data) => {
        setSchedule(data);
        setStatus("ready");
        localStorage.setItem(GROUP_STORAGE, String(groupId));
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Не удалось загрузить расписание");
        setStatus("error");
      });

    return () => controller.abort();
  }, [groupId, reloadKey]);

  useEffect(() => {
    localStorage.setItem(SUBGROUP_STORAGE, String(subgroup));
  }, [subgroup]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const currentIndex = useMemo(() => {
    if (!schedule) return 0;
    const monday = mondayIso(now);
    const exact = schedule.weeks.findIndex((week) => week.start === monday);
    if (exact >= 0) return exact;
    // Расписание могло устареть: берём ближайшую будущую неделю.
    const upcoming = schedule.weeks.findIndex((week) => week.start > monday);
    return upcoming >= 0 ? upcoming : schedule.weeks.length - 1;
  }, [schedule, now]);

  const nextIndex = schedule ? Math.min(currentIndex + 1, schedule.weeks.length - 1) : 0;
  const activeIndex = weekMode === "next" ? nextIndex : currentIndex;
  const activeWeek = schedule?.weeks[activeIndex];
  const maxDay = (activeWeek?.days.length ?? 7) - 1;
  const safeDay = Math.min(day, maxDay);
  const activeDay = activeWeek?.days[safeDay];
  const todayIso = toIso(now);
  const isToday = activeDay?.date === todayIso;
  const groupName = schedule?.group.name ?? groups.find((g) => g.id === groupId)?.name ?? "Группа";
  const nowMin = nowMinutes(now);
  const hasNextWeek = Boolean(schedule && nextIndex > currentIndex);

  const hasSplits = useMemo(
    () =>
      Boolean(
        schedule?.weeks.some((week) =>
          week.days.some((d) => d.lessons.some((l) => l.variants.some((v) => v.subgroup !== null))),
        ),
      ),
    [schedule],
  );

  const visibleLessons = useMemo(() => {
    if (!activeDay) return [];
    if (!subgroup) return activeDay.lessons;
    return activeDay.lessons
      .map((lesson) => ({
        ...lesson,
        variants: lesson.variants.filter((v) => v.subgroup === null || v.subgroup === subgroup),
      }))
      .filter((lesson) => lesson.variants.length > 0);
  }, [activeDay, subgroup]);

  const dayHasLessons = (dateIndex: number) => {
    const date = activeWeek?.days[dateIndex];
    if (!date) return false;
    if (!subgroup) return date.lessons.length > 0;
    return date.lessons.some((l) => l.variants.some((v) => v.subgroup === null || v.subgroup === subgroup));
  };

  useEffect(() => {
    dayTabsRef.current[safeDay]?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [safeDay, activeIndex]);

  useEffect(() => {
    if (!pickerOpen) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPickerOpen(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [pickerOpen]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (pickerOpen) return;
      if (event.key === "ArrowRight") setDay((d) => Math.min(d + 1, maxDay));
      if (event.key === "ArrowLeft") setDay((d) => Math.max(d - 1, 0));
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [maxDay, pickerOpen]);

  const moveDay = (delta: number) => setDay((d) => Math.min(Math.max(d + delta, 0), maxDay));

  const goToday = () => {
    setWeekMode("current");
    setDay(weekdayIndex(new Date()));
  };

  const chooseGroup = (id: number) => {
    setGroupId(id);
    setPickerOpen(false);
    setQuery("");
    setWeekMode("current");
    setDay(weekdayIndex(new Date()));
  };

  const retry = () => setReloadKey((key) => key + 1);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.name.toLowerCase().includes(q));
  }, [groups, query]);

  return (
    <div className="app">
      <header className="top">
        <div className="top__brand">
          <span className="top__kicker">Расписание</span>
          <button className="top__group" onClick={() => setPickerOpen(true)} type="button">
            {groupName}
            <ChevronIcon size={15} className="top__chevron" />
          </button>
        </div>
        <button
          className="icon-btn"
          type="button"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"}
        >
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
      </header>

      <section className="week">
        <div className="week__switch" data-mode={weekMode}>
          <span className="week__indicator" aria-hidden="true" />
          <button
            type="button"
            className={weekMode === "current" ? "is-active" : ""}
            onClick={() => setWeekMode("current")}
          >
            Текущая
          </button>
          <button
            type="button"
            className={weekMode === "next" ? "is-active" : ""}
            onClick={() => setWeekMode("next")}
            disabled={!hasNextWeek}
          >
            Следующая
          </button>
        </div>
        <div className="week__bar">
          <div className="week__meta">
            <CalendarIcon size={14} />
            <span>{activeWeek ? formatWeekRange(activeWeek.start) : "…"}</span>
          </div>
          {hasSplits ? (
            <div className="week__side">
              <span className="subgroup__label">Подгруппа</span>
              <div className="subgroup" role="group" aria-label="Фильтр по подгруппе">
                {SUBGROUP_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    title={option.title}
                    aria-pressed={subgroup === option.value}
                    className={subgroup === option.value ? "is-active" : ""}
                    onClick={() => setSubgroup(option.value)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <div className="days-wrap">
        <nav className="days" aria-label="Дни недели">
          {WEEKDAYS_SHORT.map((label, index) => {
            const date = activeWeek ? parseIso(activeWeek.days[index]?.date ?? activeWeek.start) : null;
            const isTodayTab = date ? toIso(date) === todayIso : false;
            const hasLessons = dayHasLessons(index);
            return (
              <button
                key={label}
                type="button"
                ref={(el) => {
                  dayTabsRef.current[index] = el;
                }}
                className={[
                  "day-tab",
                  index === safeDay ? "is-active" : "",
                  isTodayTab ? "is-today" : "",
                  hasLessons ? "" : "is-empty",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => setDay(index)}
                aria-pressed={index === safeDay}
              >
                <span className="day-tab__name">{label}</span>
                <span className="day-tab__num">{date ? date.getDate() : "·"}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <main
        className="day"
        onTouchStart={(event) => {
          const touch = event.touches[0];
          touchRef.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          const start = touchRef.current;
          touchRef.current = null;
          if (!start) return;
          const touch = event.changedTouches[0];
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            moveDay(dx < 0 ? 1 : -1);
          }
        }}
      >
        <div className="day__head">
          <div>
            <h2 className="day__title">{WEEKDAYS_FULL[safeDay]}</h2>
            <span className="day__date">{activeDay ? formatDayMonth(activeDay.date) : ""}</span>
          </div>
          {isToday ? (
            <span className="badge badge--today">Сегодня</span>
          ) : (
            <button className="badge badge--ghost" type="button" onClick={goToday}>
              К сегодня
            </button>
          )}
        </div>

        <div className="day__panel" key={`${activeWeek?.start ?? "empty"}-${safeDay}-${subgroup}`}>
          {status === "loading" && !schedule ? (
            <Skeleton />
          ) : status === "error" ? (
            <div className="state state--error">
              <p className="state__title">Не удалось загрузить расписание</p>
              <p className="state__text">{error}</p>
              <button className="btn" type="button" onClick={retry}>
                Попробовать снова
              </button>
            </div>
          ) : visibleLessons.length > 0 ? (
            <ul className="lessons">
              {visibleLessons.map((lesson) => (
                <LessonCard
                  key={lesson.slot}
                  lesson={lesson}
                  ongoing={
                    isToday &&
                    nowMin >= minutesOf(lesson.start) &&
                    nowMin < minutesOf(lesson.end)
                  }
                />
              ))}
            </ul>
          ) : (
            <div className="state">
              <span className="state__icon">
                <CoffeeIcon />
              </span>
              <p className="state__title">
                {subgroup && (activeDay?.lessons.length ?? 0) > 0 ? "У подгруппы пар нет" : "Пар нет"}
              </p>
              <p className="state__text">
                {subgroup && (activeDay?.lessons.length ?? 0) > 0
                  ? "В это время занятия только у другой подгруппы"
                  : "Отдыхай или повтори конспекты"}
              </p>
            </div>
          )}
        </div>
      </main>

      <footer className="foot">
        <span>свайп влево/вправо — дни</span>
        <span className="foot__dot" />
        <span>{schedule ? `обновлено ${formatTime(schedule.fetchedAt)}` : "загрузка…"}</span>
      </footer>

      {pickerOpen ? (
        <div className="sheet" role="dialog" aria-modal="true" aria-label="Выбор группы" onClick={() => setPickerOpen(false)}>
          <div className="sheet__panel" onClick={(event) => event.stopPropagation()}>
            <div className="sheet__head">
              <h2>Группа</h2>
              <button className="sheet__close" type="button" onClick={() => setPickerOpen(false)} aria-label="Закрыть">
                ×
              </button>
            </div>
            <input
              className="sheet__search"
              placeholder="Поиск группы"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoFocus
            />
            <div className="sheet__list">
              {filteredGroups.length ? (
                filteredGroups.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    className={group.id === groupId ? "sheet__item is-active" : "sheet__item"}
                    onClick={() => chooseGroup(group.id)}
                  >
                    {group.name}
                  </button>
                ))
              ) : (
                <p className="sheet__empty">Ничего не нашлось</p>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function LessonCard({ lesson, ongoing }: { lesson: LessonSlot; ongoing: boolean }) {
  const multiple = lesson.variants.length > 1;
  return (
    <li className={`lesson${ongoing ? " is-ongoing" : ""}`}>
      <div className="lesson__time">
        <span className="lesson__start">{lesson.start}</span>
        <span className="lesson__line" />
        <span className="lesson__end">{lesson.end}</span>
      </div>
      <div className="lesson__body">
        {lesson.variants.map((variant, index) => {
          const type = describeType(variant.type);
          const showLabel = variant.subgroup !== null || multiple;
          const label = variant.subgroup
            ? `${variant.subgroup} п/г`
            : `вариант ${index + 1}`;
          return (
            <div className="lesson__variant" key={`${variant.subject}-${index}`}>
              {showLabel ? (
                <span className="lesson__subgroup">
                  {variant.subgroup ? (
                    <b className="lesson__stars">{"*".repeat(variant.subgroup)}</b>
                  ) : null}
                  {label}
                </span>
              ) : null}
              <h3 className="lesson__subject">{variant.subject}</h3>
              <div className="lesson__meta">
                <span className={`tag tag--${type.kind}`}>{type.label}</span>
                {variant.room ? (
                  <span className="lesson__info">
                    <PinIcon />
                    {variant.room}
                  </span>
                ) : null}
                {variant.teacher ? (
                  <span className="lesson__info">
                    <UserIcon />
                    {variant.teacher}
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
      {ongoing ? <span className="lesson__live">сейчас</span> : null}
    </li>
  );
}

function Skeleton() {
  return (
    <ul className="lessons" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <li className="lesson lesson--skeleton" key={index}>
          <div className="skeleton skeleton--time" />
          <div className="lesson__body">
            <div className="skeleton skeleton--title" />
            <div className="skeleton skeleton--meta" />
          </div>
        </li>
      ))}
    </ul>
  );
}
