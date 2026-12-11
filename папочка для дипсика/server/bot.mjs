const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Мини-бот: ставит кнопку «Расписание» в меню чата и отвечает на /start.
 * Запускается только если заданы BOT_TOKEN и PUBLIC_URL.
 */
export function startBot() {
  const token = process.env.BOT_TOKEN?.trim();
  const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\/+$/, "");

  if (!token || !publicUrl) {
    console.warn("[bot] BOT_TOKEN или PUBLIC_URL не заданы — бот выключен");
    return;
  }
  if (!publicUrl.startsWith("https://")) {
    console.warn("[bot] Telegram Mini App требует https:// URL");
  }

  const api = async (method, payload = {}) => {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) {
      const error = new Error(`${method}: ${data.description ?? res.status}`);
      error.code = data.error_code;
      error.retryAfter = data.parameters?.retry_after;
      throw error;
    }
    return data.result;
  };

  const openKeyboard = {
    inline_keyboard: [[{ text: "📅 Открыть расписание", web_app: { url: publicUrl } }]],
  };

  async function handleUpdate(update) {
    const message = update.message;
    if (!message?.chat?.id) return;
    const text = (message.text ?? "").trim();

    if (text === "/start" || text === "/schedule" || text.startsWith("/start@")) {
      await api("sendMessage", {
        chat_id: message.chat.id,
        text: "Расписание занятий — в одно касание.\n\nВыбери группу внутри приложения, дальше она запомнится.",
        reply_markup: openKeyboard,
      });
    }
  }

  async function poll() {
    let offset = 0;
    for (;;) {
      try {
        const updates = await api("getUpdates", {
          offset,
          timeout: 30,
          allowed_updates: ["message"],
        });
        for (const update of updates) {
          offset = update.update_id + 1;
          handleUpdate(update).catch((error) => console.error("[bot] update:", error.message));
        }
      } catch (error) {
        if (error.code === 409) {
          console.error("[bot] другой экземпляр бота уже слушает getUpdates — выключено");
          return;
        }
        if (error.retryAfter) await sleep(error.retryAfter * 1000);
        else await sleep(3000);
        console.error("[bot]", error.message);
      }
    }
  }

  (async () => {
    try {
      await api("setChatMenuButton", {
        menu_button: { type: "web_app", text: "Расписание", web_app: { url: publicUrl } },
      });
      await api("setMyCommands", {
        commands: [{ command: "start", description: "Открыть расписание" }],
      });
      console.log(`[bot] меню настроено: ${publicUrl}`);
      poll();
    } catch (error) {
      console.error("[bot] не удалось запустить:", error.message);
    }
  })();
}
