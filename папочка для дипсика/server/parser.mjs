const SOURCE_URL = "https://miep.spb.ru/raspisanie/groups_ochn.html";
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_BUST = true;

const cache = {
  at: 0,
  data: null,
  promise: null,
};

/** Вытащить JSON-массив из `var name = [...]` в HTML. */
function extractArray(text, varName) {
  const re = new RegExp(`var\\s+${varName}\\s*=\\s*`);
  const m = re.exec(text);
  if (!m) throw new Error(`В странице не найден массив ${varName}`);

  const start = text.indexOf("[", m.index + m[0].length);
  if (start < 0) throw new Error(`Некорректный массив ${varName}`);

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return JSON.parse(text.slice(start, i + 1));
    }
  }
  throw new Error(`Не удалось дочитать массив ${varName}`);
}

async function fetchSource() {
  const url = CACHE_BUST ? `${SOURCE_URL}?v=${Date.now()}` : SOURCE_URL;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
  });
  if (!res.ok) throw new Error(`Сайт вуза ответил ${res.status}`);

  const buf = Buffer.from(await res.arrayBuffer());
  // Страница объявляет cp1251, но реально отдаётся UTF-8.
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("\uFFFD")) {
    try {
      text = new TextDecoder("windows-1251").decode(buf);
    } catch {
      /* оставляем utf-8 */
    }
  }
  return text;
}

async function loadSource() {
  const now = Date.now();
  if (cache.data && now - cache.at < CACHE_TTL_MS) return cache.data;
  if (cache.promise) return cache.promise;

  cache.promise = (async () => {
    try {
      const html = await fetchSource();
      const data = {
        groups: extractArray(html, "groups"),
        rasp: extractArray(html, "allRaspis"),
        fetchedAt: new Date().toISOString(),
      };
      cache.data = data;
      cache.at = Date.now();
      return data;
    } finally {
      cache.promise = null;
    }
  })();

  return cache.promise;
}

/** «07.12» -> Date с правильным годом (расписание всегда впереди). */
function parseDayMonth(value, today = new Date()) {
  const [dd, mm] = value.split(".").map(Number);
  let year = today.getFullYear();
  let date = new Date(year, mm - 1, dd);
  const halfYear = 183 * 24 * 60 * 60 * 1000;
  if (date.getTime() - today.getTime() > halfYear) date = new Date(year - 1, mm - 1, dd);
  else if (today.getTime() - date.getTime() > halfYear) date = new Date(year + 1, mm - 1, dd);
  return date;
}

function toIso(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Ячейки строки — плоский список: обычная ячейка занимает 2 колонки,
 * «половинная» (hd) — одну. Восстанавливаем 8 недель.
 */
function splitWeekCells(cells, weekCount) {
  const weeks = Array.from({ length: weekCount }, () => []);
  let week = 0;
  let width = 0;
  for (const cell of cells) {
    const span = cell.hd ? 1 : 2;
    if (week >= weekCount) break;
    weeks[week].push(cell);
    width += span;
    if (width === 2) {
      week += 1;
      width = 0;
    }
  }
  return weeks;
}

function normalizeVariants(cells) {
  const byContent = new Map();
  for (const cell of cells) {
    if (!cell || (!cell.s && !cell.sf)) continue;
    const subgroup = cell.d === "*" ? 1 : cell.d === "**" ? 2 : null;
    const subject = cell.sf || cell.s;
    const key = [subject, cell.st || "", cell.a || "", cell.t || ""].join("|");

    const existing = byContent.get(key);
    if (existing) {
      existing.markers.add(subgroup);
      continue;
    }

    byContent.set(key, {
      subject,
      short: cell.s || subject,
      type: cell.st || null,
      room: cell.a || null,
      teacher: cell.t || null,
      markers: new Set([subgroup]),
    });
  }

  return [...byContent.values()]
    .map(({ markers, ...variant }) => ({
      ...variant,
      // Одна и та же пара у обеих подгрупп (или без маркера) — общая для всех.
      subgroup: markers.size === 1 && !markers.has(null) ? [...markers][0] : null,
    }))
    .sort((a, b) => (a.subgroup ?? 9) - (b.subgroup ?? 9));
}

function normalizeGroup(entry, group, fetchedAt) {
  const days = entry.p;
  const monday = days[0];
  if (!monday || !monday.h?.length) {
    return { group, fetchedAt, weeks: [] };
  }

  const firstDate = parseDayMonth(monday.h[0].t);
  // Страховка: если сайт отдал не понедельник, выравниваем сами.
  const shift = (firstDate.getDay() + 6) % 7;
  const anchor = addDays(firstDate, -shift);

  const weeks = [];
  const weekCount = monday.h.length;
  for (let w = 0; w < weekCount; w += 1) {
    const weekStart = addDays(anchor, w * 7);
    const weekDays = [];
    for (let d = 0; d < days.length; d += 1) {
      const day = days[d];
      const date = addDays(weekStart, d);
      const lessons = [];
      for (const pair of day.p) {
        const weekCells = splitWeekCells(pair.i, weekCount)[w] || [];
        const variants = normalizeVariants(weekCells);
        if (!variants.length) continue;
        const [start, end] = pair.t.split("-").map((s) => s.trim());
        lessons.push({
          slot: pair.n,
          start,
          end,
          variants,
        });
      }
      weekDays.push({
        date: toIso(date),
        weekday: d,
        holiday: Boolean(day.h?.[w]?.d),
        lessons,
      });
    }
    weeks.push({ start: toIso(weekStart), days: weekDays });
  }

  return { group, fetchedAt, weeks };
}

export async function getGroups() {
  const data = await loadSource();
  return data.groups.map((g) => ({ id: g.Id, name: g.Name }));
}

export async function getSchedule(groupQuery) {
  const data = await loadSource();
  const query = String(groupQuery ?? "").trim();
  if (!query) throw Object.assign(new Error("Не указана группа"), { status: 400 });

  const numericId = Number(query);
  const group = data.groups.find(
    (g) => String(g.Id) === query || g.Name.toLowerCase() === query.toLowerCase(),
  ) ?? (Number.isFinite(numericId) ? data.groups.find((g) => g.Id === numericId) : undefined);

  if (!group) throw Object.assign(new Error(`Группа «${query}» не найдена`), { status: 404 });

  const entry = data.rasp.find((r) => r.g === group.Id);
  if (!entry) throw Object.assign(new Error("Для группы нет расписания"), { status: 404 });

  return normalizeGroup(entry, { id: group.Id, name: group.Name }, data.fetchedAt);
}
