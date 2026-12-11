import { loadEnv } from "../server/env.mjs";

loadEnv();

const token = process.env.BOT_TOKEN?.trim();
if (!token) {
  console.error("BOT_TOKEN не задан. Добавь его в .env или в переменные окружения.");
  process.exit(1);
}

try {
  const res = await fetch(`https://api.telegram.org/bot${token}/getMe`);
  const data = await res.json().catch(() => null);
  if (!data?.ok) {
    console.error(`Токен не принят: ${data?.description ?? `HTTP ${res.status}`}`);
    process.exit(1);
  }
  console.log(`OK: @${data.result.username} — ${data.result.first_name}`);
} catch (error) {
  console.error("Не удалось достучаться до api.telegram.org:", error.message);
  process.exit(1);
}
