interface TelegramWebApp {
  ready: () => void;
  expand: () => void;
  colorScheme: "light" | "dark";
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  disableVerticalSwipes?: () => void;
  onEvent?: (event: string, handler: () => void) => void;
  offEvent?: (event: string, handler: () => void) => void;
  initDataUnsafe?: { user?: { first_name?: string } };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function getTelegram(): TelegramWebApp | null {
  return window.Telegram?.WebApp ?? null;
}

let scriptPromise: Promise<void> | null = null;

/** Не блокируем первый рендер: скрипт Telegram грузится асинхронно. */
export function loadTelegramScript(): Promise<void> {
  if (window.Telegram?.WebApp) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve) => {
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-web-app.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });

  return scriptPromise;
}

export function initTelegram(): TelegramWebApp | null {
  const tg = getTelegram();
  if (!tg) return null;
  tg.ready();
  tg.expand();
  try {
    tg.disableVerticalSwipes?.();
  } catch {
    /* старые версии клиента */
  }
  return tg;
}

export const THEME_COLORS = {
  dark: { header: "#0c0d10", background: "#0c0d10" },
  light: { header: "#f7f5f0", background: "#f7f5f0" },
} as const;

export function syncTelegramTheme(tg: TelegramWebApp | null, theme: "dark" | "light") {
  if (!tg) return;
  const c = THEME_COLORS[theme];
  try {
    tg.setHeaderColor?.(c.header);
    tg.setBackgroundColor?.(c.background);
    tg.setBottomBarColor?.(c.background);
  } catch {
    /* не критично */
  }
}

export function getTelegramUserName(): string | null {
  return getTelegram()?.initDataUnsafe?.user?.first_name ?? null;
}
