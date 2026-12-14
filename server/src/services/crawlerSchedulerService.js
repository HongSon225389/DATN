import SourceArticle from "../models/SourceArticle.js";
import {
  crawlFloodSources,
  parseSourceSelection,
} from "./floodCrawlerService.js";
import { crawlTrafficSource } from "./trafficCrawlerService.js";

const DEFAULT_INTERVAL_MINUTES = 30;
const DEFAULT_DAYS = 365;
const DEFAULT_LIMIT = 20;
const DEFAULT_MAX_PAGES = 10;

let timer = null;
let running = false;

const booleanFromEnv = (value, fallback) => {
  if (value === undefined) return fallback;
  return !["0", "false", "no", "off"].includes(
    String(value).trim().toLowerCase(),
  );
};

const integerFromEnv = (name, fallback, { min, max }) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    console.warn(
      `[CRAWLER] ${name} không hợp lệ; dùng giá trị mặc định ${fallback}.`,
    );
    return fallback;
  }
  return value;
};

const saveArticles = async (articles) => {
  const uniqueArticles = [
    ...new Map(articles.map((article) => [article.url, article])).values(),
  ];
  let inserted = 0;
  let existing = 0;

  for (const article of uniqueArticles) {
    const { contentFingerprint, ...document } = article;
    const outcome = await SourceArticle.updateOne(
      { url: document.url },
      { $setOnInsert: document },
      { upsert: true },
    );
    if (outcome.upsertedCount) inserted += 1;
    else existing += 1;
  }

  return { matched: uniqueArticles.length, inserted, existing };
};

const readOptions = () => ({
  days: integerFromEnv("CRAWLER_DAYS", DEFAULT_DAYS, {
    min: 1,
    max: 3650,
  }),
  limit: integerFromEnv("CRAWLER_LIMIT", DEFAULT_LIMIT, { min: 1, max: 100 }),
  maxPages: integerFromEnv("CRAWLER_MAX_PAGES", DEFAULT_MAX_PAGES, {
    min: 1,
    max: 100,
  }),
});

const runScheduledCrawlers = async () => {
  if (running) {
    console.warn("[CRAWLER] Bỏ qua lượt mới vì lượt trước vẫn đang chạy.");
    return { skipped: true };
  }

  running = true;
  const startedAt = Date.now();
  const options = readOptions();
  const summary = { flood: null, traffic: null };
  console.log(`[CRAWLER] Bắt đầu lượt tự động lúc ${new Date().toISOString()}.`);

  try {
    await SourceArticle.init();

    try {
      const sources = parseSourceSelection(
        process.env.CRAWLER_FLOOD_SOURCES?.trim() || "all",
      );
      const results = await crawlFloodSources({
        sources,
        days: options.days,
        limit: options.limit,
        maxPages: options.maxPages,
      });
      const saved = await saveArticles(
        results.flatMap((result) => result.articles),
      );
      summary.flood = {
        ...saved,
        failedSources: results
          .filter((result) => result.failed)
          .map((result) => result.source),
        errors: results.reduce(
          (count, result) => count + result.errors.length,
          0,
        ),
      };
      console.log("[CRAWLER] Kết quả ngập:", summary.flood);
    } catch (error) {
      summary.flood = { error: error.message };
      console.error("[CRAWLER] Crawler ngập thất bại:", error.message);
    }

    try {
      const result = await crawlTrafficSource({
        source: process.env.CRAWLER_TRAFFIC_SOURCE?.trim() || "vov",
        days: options.days,
        limit: options.limit,
      });
      summary.traffic = {
        ...(await saveArticles(result.articles)),
        errors: result.errors.length,
      };
      console.log("[CRAWLER] Kết quả tắc nghẽn:", summary.traffic);
    } catch (error) {
      summary.traffic = { error: error.message };
      console.error("[CRAWLER] Crawler tắc nghẽn thất bại:", error.message);
    }

    console.log(
      `[CRAWLER] Hoàn tất lượt tự động sau ${Math.round((Date.now() - startedAt) / 1000)} giây.`,
    );
    return summary;
  } finally {
    running = false;
  }
};

const startCrawlerScheduler = () => {
  if (!booleanFromEnv(process.env.CRAWLER_SCHEDULER_ENABLED, true)) {
    console.log("[CRAWLER] Đã tắt crawler tự động bằng cấu hình.");
    return null;
  }
  if (timer) return timer;

  const intervalMinutes = integerFromEnv(
    "CRAWLER_INTERVAL_MINUTES",
    DEFAULT_INTERVAL_MINUTES,
    { min: 5, max: 1440 },
  );
  const intervalMs = intervalMinutes * 60_000;

  timer = setInterval(() => {
    runScheduledCrawlers().catch((error) =>
      console.error("[CRAWLER] Lỗi ngoài dự kiến:", error.message),
    );
  }, intervalMs);
  timer.unref();

  console.log(`[CRAWLER] Đã lên lịch tự động mỗi ${intervalMinutes} phút.`);
  if (booleanFromEnv(process.env.CRAWLER_RUN_ON_START, false)) {
    runScheduledCrawlers().catch((error) =>
      console.error("[CRAWLER] Lỗi ngoài dự kiến:", error.message),
    );
  }
  return timer;
};

const stopCrawlerScheduler = () => {
  if (timer) clearInterval(timer);
  timer = null;
};

export {
  runScheduledCrawlers,
  startCrawlerScheduler,
  stopCrawlerScheduler,
};
