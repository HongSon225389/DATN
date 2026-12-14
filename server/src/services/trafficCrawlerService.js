import { createHash } from "node:crypto";

import { VOV_TRAFFIC_SEEDS } from "../config/trafficSourceSeeds.js";
import { parseSitemap } from "./floodCrawlerService.js";

const TRAFFIC_WORDS = [
  "ùn tắc",
  "ùn ứ",
  "tắc đường",
  "tắc nghẽn",
  "ách tắc",
  "kẹt xe",
];
const HANOI_WORDS = ["hà nội", "thủ đô"];
const OTHER_CITY_WORDS = [
  "tp.hcm",
  "thành phố hồ chí minh",
  "sài gòn",
  "đà nẵng",
  "cần thơ",
];
const INCIDENT_WORDS = [
  "đang ùn",
  "ùn tắc kéo dài",
  "ùn ứ kéo dài",
  "gây ùn tắc",
  "gây ùn ứ",
  "giao thông tê liệt",
  "phương tiện nhích từng",
  "xảy ra ùn",
];
const TRAFFIC_SLUG =
  /(un-tac|un-u|tac-duong|tac-nghen|ach-tac|ket-xe|diem-nghen)/i;

const SOURCES = {
  vov: {
    publisher: "VOV Giao thông",
    hosts: ["vovgiaothong.vn", "www.vovgiaothong.vn"],
    sitemap: "https://vovgiaothong.vn/sitemap.xml",
    listings: ["https://vovgiaothong.vn/giao-thong/"],
    seeds: VOV_TRAFFIC_SEEDS,
    articlePath: /^\/(news|newsaudio)\//,
  },
};

const decodeEntities = (value = "") =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replace(/&#(\d+);/g, (_, number) => String.fromCodePoint(Number(number)));

const cleanText = (value = "") =>
  decodeEntities(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const metaValue = (html, names) => {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
        "i",
      ),
      new RegExp(
        `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`,
        "i",
      ),
    ];
    for (const pattern of patterns) {
      const match = html.match(pattern);
      if (match) return cleanText(match[1]);
    }
  }
  return "";
};

const fetchText = async (url, maxBytes = 5_000_000) => {
  const response = await fetch(url, {
    headers: {
      Accept: "text/html,application/xml;q=0.9,*/*;q=0.1",
      "User-Agent":
        "HanoiFloodRoutingResearch/1.0 (+educational traffic-source collection)",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} khi tải ${url}`);
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    throw new Error(`Phản hồi vượt ${maxBytes} byte`);
  }
  return text;
};

const validCandidate = (url, config) => {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === "https:" &&
      config.hosts.includes(parsed.hostname) &&
      config.articlePath.test(parsed.pathname)
    );
  } catch {
    return false;
  }
};

const discoverArticleLinks = (html, baseUrl, config) =>
  [...html.matchAll(/<a[^>]+href=["']([^"'#]+)(?:#[^"']*)?["']/gi)]
    .map((match) => {
      try {
        return new URL(decodeEntities(match[1]), baseUrl).href;
      } catch {
        return null;
      }
    })
    .filter((url) => url && validCandidate(url, config));

const paragraphs = (html) =>
  [...html.matchAll(/<p[^>]*>([^]*?)<\/p>/gi)]
    .map((match) => cleanText(match[1]))
    .filter(
      (text) =>
        text.length >= 20 &&
        !/^(email|điện thoại|©|your browser does not support)/i.test(text),
    );

const articleContent = (html) => {
  const joined = paragraphs(html).join("\n");
  return joined
    .split(/\n(?:Danh mục gốc|Cơ quan chủ quản:)/i, 1)[0]
    .slice(0, 50_000);
};

const extractLocationHints = (content) =>
  [
    ...new Set(
      content
        .split(/(?<=[.!?])\s+/)
        .filter(
          (sentence) =>
            sentence.length <= 500 &&
            /(đường|phố|nút giao|ngã tư|cầu|hầm|vành đai|cao tốc|quốc lộ|đoạn|tuyến)/i.test(
              sentence,
            ) &&
            TRAFFIC_WORDS.some((word) =>
              sentence.toLocaleLowerCase("vi").includes(word),
            ),
        ),
    ),
  ].slice(0, 30);

const classifyTrafficArticle = (
  { title = "", summary = "", content = "" },
  { allowContentHanoi = false } = {},
) => {
  const normalizedTitle = title.toLocaleLowerCase("vi");
  const headlineText = `${title} ${summary}`.toLocaleLowerCase("vi");
  const text = `${headlineText} ${content}`.toLocaleLowerCase("vi");
  const explicitOtherCity = OTHER_CITY_WORDS.some((word) =>
    normalizedTitle.includes(word),
  );
  const hanoiEvidence = allowContentHanoi ? text : headlineText;
  const hanoi =
    !explicitOtherCity &&
    HANOI_WORDS.some((word) => hanoiEvidence.includes(word));
  // Nội dung cuối trang thường chứa liên kết bài liên quan. Chỉ tiêu đề/tóm tắt
  // được quyền quyết định đây có phải bài ùn tắc hay không.
  const traffic = TRAFFIC_WORDS.some((word) => headlineText.includes(word));
  const incident = INCIDENT_WORDS.some((word) => text.includes(word));
  return {
    matched: hanoi && traffic,
    informationType: incident ? "traffic_report" : "traffic_analysis",
  };
};

const parseTrafficArticle = (html, url, publisher, options = {}) => {
  const title =
    metaValue(html, ["og:title", "twitter:title"]) ||
    cleanText(html.match(/<title[^>]*>([^]*?)<\/title>/i)?.[1]);
  const content = articleContent(html);
  const articleParagraphs = content.split("\n").filter(Boolean);
  const summary = (
    metaValue(html, ["og:description", "description", "twitter:description"]) ||
    articleParagraphs[0] ||
    ""
  ).slice(0, 5000);
  const rawDate =
    metaValue(html, ["article:published_time", "datePublished", "pubdate"]) ||
    html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1] ||
    html.match(/["']datePublished["']\s*:\s*["']([^"']+)["']/i)?.[1] ||
    "";
  const publishedAt =
    rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(rawDate) : null;
  const classification = classifyTrafficArticle(
    { title, summary, content },
    options,
  );
  return {
    url,
    title: title.slice(0, 500),
    publisher,
    summary,
    content,
    publishedAt,
    collectionMethod: "automatic",
    informationType: classification.informationType,
    suggestedLocations: extractLocationHints(content),
    processingStatus: "completed",
    processedAt: new Date(),
    reviewStatus: "pending",
    contentFingerprint: createHash("sha256")
      .update(`${title}\n${content}`)
      .digest("hex"),
    matched: classification.matched,
  };
};

const crawlTrafficSource = async ({
  source = "vov",
  days = 365,
  limit = 20,
  delayMs = 300,
  urls = [],
} = {}) => {
  const config = SOURCES[source];
  if (!config) throw new Error(`Nguồn không hỗ trợ: ${source}`);
  if (!Number.isInteger(days) || days < 1 || days > 3650)
    throw new Error("days phải từ 1 đến 3650");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("limit phải từ 1 đến 100");

  const cutoff = Date.now() - days * 86_400_000;
  let pagesScanned = 0;
  let discovered;
  if (urls.length) {
    discovered = urls.map((url) => ({
      url,
      lastModified: null,
      discovery: "manual_url",
    }));
  } else {
    const byUrl = new Map();
    const sitemapEntries = parseSitemap(await fetchText(config.sitemap));
    pagesScanned += 1;
    for (const entry of sitemapEntries) {
      if (
        validCandidate(entry.url, config) &&
        TRAFFIC_SLUG.test(new URL(entry.url).pathname) &&
        (!entry.lastModified ||
          Number.isNaN(Date.parse(entry.lastModified)) ||
          Date.parse(entry.lastModified) >= cutoff)
      ) {
        byUrl.set(entry.url, { ...entry, discovery: "sitemap" });
      }
    }
    for (const listing of config.listings ?? []) {
      const html = await fetchText(listing);
      pagesScanned += 1;
      for (const url of discoverArticleLinks(html, listing, config)) {
        if (TRAFFIC_SLUG.test(new URL(url).pathname)) {
          byUrl.set(url, { url, lastModified: null, discovery: "listing" });
        }
      }
    }
    for (const url of config.seeds ?? []) {
      if (validCandidate(url, config)) {
        byUrl.set(url, { url, lastModified: null, discovery: "verified_seed" });
      }
    }
    discovered = [...byUrl.values()];
  }
  const candidates = discovered.slice(0, Math.min(limit * 20, 300));
  const articles = [];
  const errors = [];
  const rejected = { outsidePeriod: 0, missingContent: 0, notHanoiTraffic: 0 };

  for (const candidate of candidates) {
    if (articles.length >= limit) break;
    try {
      const article = parseTrafficArticle(
        await fetchText(candidate.url),
        candidate.url,
        config.publisher,
        { allowContentHanoi: candidate.discovery === "verified_seed" },
      );
      if (!article.title) rejected.missingContent += 1;
      else if (article.publishedAt && article.publishedAt.getTime() < cutoff)
        rejected.outsidePeriod += 1;
      else if (!article.matched) rejected.notHanoiTraffic += 1;
      else {
        delete article.matched;
        articles.push(article);
      }
    } catch (error) {
      errors.push({ url: candidate.url, message: error.message });
    }
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  return {
    source,
    discoveryUrl: config.sitemap,
    pagesScanned,
    candidates: candidates.length,
    rejected,
    articles,
    errors,
  };
};

export {
  SOURCES,
  classifyTrafficArticle,
  crawlTrafficSource,
  discoverArticleLinks,
  parseTrafficArticle,
};
