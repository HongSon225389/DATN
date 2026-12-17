import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/config/db.js";
import SourceArticle from "../src/models/SourceArticle.js";
import {
  classifyArticle,
  parseArticle,
} from "../src/services/floodCrawlerService.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

const DEFAULT_URL =
  "https://tuoitre.vn/29-diem-ngap-o-ha-noi-xe-co-khong-the-luu-thong-20251007120908836.htm";

const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const decodeEntities = (value = "") => value
  .replaceAll("&nbsp;", " ")
  .replaceAll("&amp;", "&")
  .replaceAll("&quot;", '"')
  .replaceAll("&#39;", "'")
  .replaceAll("&lt;", "<")
  .replaceAll("&gt;", ">")
  .replace(/&#x([0-9a-f]+);/gi, (_, value) =>
    String.fromCodePoint(Number.parseInt(value, 16)))
  .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)));

const cleanText = (value = "") => decodeEntities(value)
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const validateUrl = (value) => {
  const url = new URL(value);
  if (url.protocol !== "https:" || !["tuoitre.vn", "www.tuoitre.vn"].includes(url.hostname)) {
    throw new Error("Script này chỉ cho phép crawler bài HTTPS trên tuoitre.vn");
  }
  return url.href;
};

const fetchArticle = async (url) => {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xhtml+xml",
      "User-Agent":
        "HanoiFloodRoutingResearch/1.0 (+educational flood-source collection)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} khi tải ${url}`);
  const html = await response.text();
  if (Buffer.byteLength(html, "utf8") > 8_000_000) {
    throw new Error("Nội dung bài vượt giới hạn 8 MB");
  }
  return html;
};

const extractMainArticle = (html) => {
  const start = html.search(/<div[^>]+class=["'][^"']*detail-content[^"']*["'][^>]+(?:data-role=["']content["']|itemprop=["']articleBody["'])[^>]*>/i);
  if (start < 0) throw new Error("Không tìm thấy vùng nội dung detail-content");
  const rest = html.slice(start);
  const end = rest.search(/<div[^>]+class=["'][^"']*(?:box-author-detail|detail-author-bot|formreactdetail)[^"']*["'][^>]*>/i);
  const bodyHtml = end >= 0 ? rest.slice(0, end) : rest;
  const paragraphs = [...bodyHtml.matchAll(/<(?:p|figcaption|li)[^>]*>([^]*?)<\/(?:p|figcaption|li)>/gi)]
    .map((match) => cleanText(match[1]))
    .filter((text) => text.length >= 20);
  const content = paragraphs.join("\n").slice(0, 50_000);
  const suggestedLocations = [...new Set(
    paragraphs.filter((text) =>
      text.length <= 7000 &&
      /(ngập|úng ngập|đọng nước|nước dâng|không thể lưu thông)/i.test(text) &&
      !/(quảng cáo|đăng ký|tin liên quan|ĐỌC NGAY|nguy cơ|khuyến cáo|dự báo)/i.test(text) &&
      !/^Sáng\s+\d{1,2}[-/]\d{1,2}.*bắt đầu/i.test(text) &&
      /(đường|phố|ngõ|nút giao|cầu|hầm|đại lộ|ngã ba|ngã tư|phường|quận|huyện|khu đô thị)/i.test(text)),
  )].slice(0, 50);
  return { content, suggestedLocations };
};

const main = async () => {
  const url = validateUrl(valueOf("--url", DEFAULT_URL));
  const save = process.argv.includes("--save");
  const html = await fetchArticle(url);
  const article = parseArticle(
    html,
    url,
    "Báo Tuổi Trẻ",
    "flood_report",
  );
  if (!article.publishedAt) {
    const timestamp = url.match(/-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})\d*\.htm$/);
    if (timestamp) {
      const [, year, month, day, hour, minute] = timestamp;
      article.publishedAt = new Date(
        `${year}-${month}-${day}T${hour}:${minute}:00+07:00`,
      );
    }
  }
  const extracted = extractMainArticle(html);
  article.content = extracted.content;
  article.suggestedLocations = extracted.suggestedLocations;

  const isFloodIncident = classifyArticle(article, { requireHanoiTitle: true });
  const hasLocationEvidence = article.suggestedLocations.length > 0;
  const accepted = Boolean(article.title && isFloodIncident && hasLocationEvidence);
  let database = "not_requested";

  if (save) {
    if (!accepted) {
      throw new Error(
        "Không lưu vì bài chưa đủ bằng chứng sự cố ngập Hà Nội hoặc chưa trích được địa điểm",
      );
    }
    await connectDB();
    await SourceArticle.init();
    const { contentFingerprint, ...document } = article;
    const outcome = await SourceArticle.updateOne(
      { url: document.url },
      { $setOnInsert: document },
      { upsert: true },
    );
    database = outcome.upsertedCount ? "inserted" : "already_exists";
  }

  const { contentFingerprint, ...output } = article;
  console.log(JSON.stringify({
    accepted,
    checks: {
      hasTitle: Boolean(article.title),
      isHanoiFloodIncident: isFloodIncident,
      hasLocationEvidence,
      extractedLocationCount: article.suggestedLocations.length,
    },
    saved: save,
    database,
    article: output,
  }, null, 2));
};

main()
  .catch((error) => {
    console.error("Crawler Tuổi Trẻ thất bại:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
