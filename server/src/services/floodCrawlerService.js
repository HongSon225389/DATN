import { createHash } from "node:crypto";

const FLOOD_WORDS = [
  "ngập",
  "ngập úng",
  "úng ngập",
  "ngập sâu",
  "nước dâng",
  "mưa lớn",
  "lũ",
  "lụt",
];
const HANOI_WORDS = ["hà nội", "thủ đô"];
const NON_LOCAL_CONTEXT = [
  "ủng hộ đồng bào",
  "quyên góp ủng hộ",
  "cứu trợ",
  "miền trung bị",
  "bão lũ miền trung",
];
const NON_INCIDENT_CONTEXT = [
  "bài học kinh nghiệm",
  "chia sẻ kinh nghiệm",
  "hội thảo",
  "tập huấn",
  "giải pháp chống ngập",
  "dự án chống ngập",
  "quy hoạch chống ngập",
];
const INCIDENT_WORDS = [
  "đang ngập",
  "bị ngập",
  "gây ngập",
  "ngập sâu",
  "ngập cục bộ",
  "điểm ngập",
  "điểm úng ngập",
  "nhiều nơi ngập",
  "nước dâng",
  "nước đang rút",
  "mực nước",
  "cảnh báo ngập",
  "nguy cơ ngập",
  "ngập lụt",
  "úng ngập tại",
];
const FLOOD_SLUG =
  /(ngap|ung-ngap|mua-lon|lu(?:-|\b)|lut|nuoc-dang|thoat-nuoc)/i;

const SOURCES = {
  vov: {
    publisher: "VOV Giao thông",
    hosts: ["vovgiaothong.vn", "www.vovgiaothong.vn"],
    sitemap: "https://vovgiaothong.vn/sitemap.xml",
    articlePath: /^\/(news|newsaudio)\//,
    scope: "title_hanoi",
    informationType: "flood_report",
  },
  hanoi: {
    publisher: "Cổng thông tin điện tử Hà Nội",
    hosts: ["hanoi.gov.vn", "www.hanoi.gov.vn"],
    listing: "https://hanoi.gov.vn/tin-so-nganh",
    articlePath: /^\/tin-so-nganh\/.+\.htm$/i,
    scope: "hanoi_domain",
    informationType: "flood_report",
    delayMs: 5000,
    pagination: "hanoi_api",
  },
  nchmf: {
    publisher: "Trung tâm Dự báo KTTV Quốc gia",
    hosts: ["nchmf.gov.vn", "www.nchmf.gov.vn"],
    listing:
      "https://nchmf.gov.vn/kttv/vi-VN/1/thuy-van-nguy-hiem-15-18.html?pageindex=1",
    pageUrl: (page) =>
      `https://nchmf.gov.vn/kttv/vi-VN/1/thuy-van-nguy-hiem-15-18.html?pageindex=${page}`,
    articlePath: /^\/kttv\/vi-VN\/1\/.+-post\d+\.html$/i,
    scope: "title_hanoi",
    informationType: "risk_warning",
  },
  dmc: {
    publisher: "Cục Quản lý đê điều và Phòng, chống thiên tai",
    hosts: ["dmc.gov.vn", "www.dmc.gov.vn"],
    listing:
      "https://dmc.gov.vn/tin-trong-nuoc-quoc-te-dtc-pt32.html?lang=vi-VN&page=1",
    pageUrl: (page) =>
      `https://dmc.gov.vn/tin-trong-nuoc-quoc-te-dtc-pt32.html?lang=vi-VN&page=${page}`,
    articlePath: /^\/(bai-viet|news-detail|chi-tiet-bai-viet-dtc)\/.+\.html$/i,
    scope: "title_hanoi",
    informationType: "flood_report",
  },
  drainage: {
    publisher: "Công ty Thoát nước Hà Nội",
    hosts: ["thoatnuochanoi.vn", "www.thoatnuochanoi.vn"],
    listing: "https://thoatnuochanoi.vn/api/News/genNewsPage?request=0&page=1",
    pageUrl: (page) =>
      `https://thoatnuochanoi.vn/api/News/genNewsPage?request=0&page=${page}`,
    articlePath: /^\/tin-tuc-chi-tiet\/\d+\//i,
    scope: "hanoi_domain",
    informationType: "flood_report",
    discovery: "json",
  },
};

const decodeEntities = (value = "") =>
  value
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const cleanText = (value = "") =>
  decodeEntities(value)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const metaValue = (html, names) => {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    for (const pattern of [
      new RegExp(
        `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)["']`,
        "i",
      ),
      new RegExp(
        `<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`,
        "i",
      ),
    ]) {
      const match = html.match(pattern);
      if (match) return cleanText(match[1]);
    }
  }
  return "";
};

const parseSitemap = (xml) =>
  [...xml.matchAll(/<url>([^]*?)<\/url>/gi)]
    .map((match) => {
      const location = match[1].match(/<loc>([^<]+)<\/loc>/i)?.[1];
      return location
        ? {
            url: decodeEntities(location.trim()),
            lastModified:
              match[1].match(/<lastmod>([^<]+)<\/lastmod>/i)?.[1]?.trim() ||
              null,
          }
        : null;
    })
    .filter(Boolean);

//Kiểm tra bai viết có phải tin ngập phù hợp hay không
const classifyArticle = (
  { title = "", summary = "" },
  { requireHanoiTitle = true } = {},
) => {
  const normalizedTitle = title.toLocaleLowerCase("vi");
  const text = `${title} ${summary}`.toLocaleLowerCase("vi");
  return (
    !NON_LOCAL_CONTEXT.some((phrase) => text.includes(phrase)) &&
    !NON_INCIDENT_CONTEXT.some((phrase) => text.includes(phrase)) &&
    FLOOD_WORDS.some((word) => text.includes(word)) &&
    INCIDENT_WORDS.some((phrase) => text.includes(phrase)) &&
    (!requireHanoiTitle ||
      HANOI_WORDS.some((word) => normalizedTitle.includes(word)))
  );
};

const firstMeaningfulParagraph = (html) => {
  const lead = html.match(
    /<p[^>]*class=["'][^"']*standfirst[^"']*["'][^>]*>([^]*?)<\/p>/i,
  )?.[1];
  if (cleanText(lead)) return cleanText(lead);
  return (
    [...html.matchAll(/<p[^>]*>([^]*?)<\/p>/gi)]
      .map((m) => cleanText(m[1]))
      .find((t) => t.length >= 40 && !/^(email|điện thoại|©)/i.test(t)) || ""
  );
};

const extractLocationHints = (html) =>
  [
    ...new Set(
      [...html.matchAll(/<(?:figcaption|p)[^>]*>([^]*?)<\/(?:figcaption|p)>/gi)]
        .map((m) => cleanText(m[1]))
        .filter(
          (t) =>
            t.length >= 10 &&
            t.length <= 500 &&
            /(ngập|úng ngập|đọng nước)/i.test(t) &&
            /(đường|phố|nút giao|cầu|hầm|khu vực|tại)/i.test(t),
        ),
    ),
  ].slice(0, 20);

//Phân tích 1 bài viết, trích xuất các thông tin quan trọng
const parseArticle = (
  html,
  url,
  publisher,
  informationType = "flood_report",
) => {
  const title =
    metaValue(html, ["og:title", "twitter:title"]) ||
    cleanText(html.match(/<title[^>]*>([^]*?)<\/title>/i)?.[1]);
  const summary =
    metaValue(html, ["og:description", "description", "twitter:description"]) ||
    firstMeaningfulParagraph(html);
  const rawDate =
    metaValue(html, ["article:published_time", "datePublished", "pubdate"]) ||
    html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1] ||
    "";
  const publishedAt =
    rawDate && !Number.isNaN(Date.parse(rawDate)) ? new Date(rawDate) : null;
  return {
    url,
    title: title.slice(0, 500),
    publisher,
    summary: summary.slice(0, 5000),
    publishedAt,
    collectionMethod: "automatic",
    informationType,
    suggestedLocations: extractLocationHints(html),
    processingStatus: "completed",
    processedAt: new Date(),
    reviewStatus: "pending",
    contentFingerprint: createHash("sha256")
      .update(`${title}\n${summary}`)
      .digest("hex"),
  };
};

// Hàm tải dữ liệu
const fetchText = async (
  url,
  {
    maxBytes = 5_000_000,
    accept = "text/html,application/xml,application/json;q=0.9,*/*;q=0.1",
    method = "GET",
    body,
  } = {},
) => {
  const headers = {
    "User-Agent":
      "HanoiFloodRoutingResearch/1.0 (+educational flood-source collection)",
    Accept: accept,
  };
  if (body)
    headers["Content-Type"] =
      "application/x-www-form-urlencoded; charset=UTF-8";
  const response = await fetch(url, {
    method,
    body,
    headers,
    redirect: "follow",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} khi tải ${url}`);
  const text = await response.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes)
    throw new Error(`Phản hồi vượt ${maxBytes} byte`);
  return text;
};

const validCandidate = (url, config) => {
  try {
    const p = new URL(url);
    return (
      p.protocol === "https:" &&
      config.hosts.includes(p.hostname) &&
      config.articlePath.test(p.pathname)
    );
  } catch {
    return false;
  }
};
const htmlLinks = (html, base, config) =>
  [...html.matchAll(/<a[^>]+href=["']([^"'#]+)(?:#[^"']*)?["']/gi)]
    .map((m) => {
      try {
        return new URL(decodeEntities(m[1]), base).href;
      } catch {
        return null;
      }
    })
    .filter(
      (url) =>
        url &&
        validCandidate(url, config) &&
        FLOOD_SLUG.test(new URL(url).pathname),
    );
const xmlValue = (block, name) =>
  cleanText(
    block.match(
      new RegExp(`<(?:\\w+:)?${name}[^>]*>([^]*?)<\\/(?:\\w+:)?${name}>`, "i"),
    )?.[1] || "",
  );
const parseDrainageRows = (payload) => {
  try {
    return JSON.parse(payload);
  } catch {
    return [
      ...payload.matchAll(
        /<(?:\w+:)?tnNews\b[^>]*>([^]*?)<\/(?:\w+:)?tnNews>/gi,
      ),
    ].map((match) => ({
      Id: Number(xmlValue(match[1], "Id")),
      Title: xmlValue(match[1], "Title"),
      Summary: xmlValue(match[1], "Summary"),
      NewsSource: xmlValue(match[1], "NewsSource"),
    }));
  }
};
const parseVietnameseDate = (value = "") => {
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const date = new Date(
    `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}T00:00:00+07:00`,
  );
  return Number.isNaN(date.getTime()) ? null : date;
};

const hanoiApiOptions = (html, page) => {
  const variable = (name) =>
    html.match(new RegExp(`var\\s+${name}\\s*=\\s*['\"]([^'\"]*)`))?.[1] || "";
  const pageSize =
    html.match(
      /<select[^>]+id=["']news-zone-page-size["'][^>]*>[^]*?<option[^>]+value=["']([^"']+)/i,
    )?.[1] || "";
  const dataIds = [...html.matchAll(/data-id=["']([^"']+)["']/gi)].map(
    (match) => match[1],
  );
  const body = new URLSearchParams({
    PageIndex: String(page - 1),
    PageSize: pageSize,
    Catname: variable("mo_CatName"),
    LanguageId: variable("mo_LanguageId"),
    ZoomSize: variable("mo_ZoomSize"),
    Site: variable("mo_SiteId"),
  });
  for (const id of [...new Set(dataIds)]) body.append("DataIds[]", id);
  return {
    method: "POST",
    body,
  };
};

// Tìm các URL bài viết có khả năng liên quan
const discoverCandidates = async (config, days, limit, maxPages) => {
  const cutoff = Date.now() - days * 86400000;
  if (config.sitemap)
    return {
      pagesScanned: 1,
      candidates: parseSitemap(await fetchText(config.sitemap)).filter(
        ({ url, lastModified }) =>
          validCandidate(url, config) &&
          FLOOD_SLUG.test(new URL(url).pathname) &&
          (!lastModified ||
            Number.isNaN(Date.parse(lastModified)) ||
            Date.parse(lastModified) >= cutoff),
      ),
    };

  const found = new Set();
  let pagesScanned = 0;
  let hanoiShell = null;
  for (let page = 1; page <= maxPages; page += 1) {
    let url = config.pageUrl?.(page) || config.listing;
    let options = {};
    if (config.discovery === "json")
      options.accept = "application/json, application/xml;q=0.9";
    if (config.pagination === "hanoi_api") {
      if (!hanoiShell) hanoiShell = await fetchText(config.listing);
      if (page === 1) {
        for (const link of htmlLinks(hanoiShell, config.listing, config))
          found.add(link);
        pagesScanned += 1;
        continue;
      }
      url = "https://hanoi.gov.vn/api/NewsZone/NewsZone";
      options = hanoiApiOptions(hanoiShell, page);
    }
    const payload = await fetchText(url, options);
    pagesScanned += 1;
    if (config.discovery === "json") {
      const rows = parseDrainageRows(payload);
      if (!rows.length) break;
      for (const row of rows.filter((item) =>
        classifyArticle(
          { title: item.Title, summary: item.Summary },
          { requireHanoiTitle: false },
        ),
      )) {
        const url = `https://thoatnuochanoi.vn/tin-tuc-chi-tiet/${row.Id}/${row.NewsSource}`;
        found.add(
          JSON.stringify({
            url,
            title: cleanText(row.Title),
            summary: cleanText(row.Summary),
            publishedAt:
              parseVietnameseDate(row.ThoiGian)?.toISOString() || null,
          }),
        );
      }
    } else {
      const links = htmlLinks(payload, url, config);
      if (!links.length && !config.pageUrl && config.pagination !== "hanoi_api")
        break;
      for (const link of links) found.add(link);
    }
    if (found.size >= Math.min(limit * 20, 200)) break;
    if (config.delayMs)
      await new Promise((resolve) => setTimeout(resolve, config.delayMs));
  }
  return {
    pagesScanned,
    candidates: [...found].map((value) => {
      if (config.discovery !== "json")
        return { url: value, lastModified: null };
      const seed = JSON.parse(value);
      return { url: seed.url, lastModified: seed.publishedAt, seed };
    }),
  };
};

const crawlFloodSource = async ({
  source = "vov",
  days = 90,
  limit = 20,
  maxPages = 10,
  delayMs,
  urls = [],
} = {}) => {
  const config = SOURCES[source];
  if (!config) throw new Error(`Nguồn không hỗ trợ: ${source}`);
  if (!Number.isInteger(days) || days < 1 || days > 3650)
    throw new Error("days phải từ 1 đến 3650");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error("limit phải từ 1 đến 100");
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 100)
    throw new Error("maxPages phải từ 1 đến 100");
  const discovery = urls.length
    ? {
        pagesScanned: 0,
        candidates: urls.map((url) => ({ url, lastModified: null })),
      }
    : await discoverCandidates(config, days, limit, maxPages);
  const candidates = discovery.candidates
    .filter(({ url }) => validCandidate(url, config))
    .slice(0, Math.min(limit * 20, 200));
  const articles = [];
  const errors = [];
  const rejected = {
    outsidePeriod: 0,
    missingContent: 0,
    notHanoiFlood: 0,
    notIncident: 0,
  };
  const cutoff = Date.now() - days * 86400000;
  for (const candidate of candidates) {
    if (articles.length >= limit) break;
    try {
      const article = parseArticle(
        await fetchText(candidate.url),
        candidate.url,
        config.publisher,
        config.informationType,
      );
      if (!article.title && candidate.seed?.title) {
        article.title = candidate.seed.title;
        article.summary = candidate.seed.summary;
        article.publishedAt = candidate.seed.publishedAt
          ? new Date(candidate.seed.publishedAt)
          : null;
        article.contentFingerprint = createHash("sha256")
          .update(`${article.title}\n${article.summary}`)
          .digest("hex");
      }
      if (!article.title) rejected.missingContent += 1;
      else if (article.publishedAt && article.publishedAt.getTime() < cutoff)
        rejected.outsidePeriod += 1;
      else if (
        !FLOOD_WORDS.some((word) =>
          `${article.title} ${article.summary}`
            .toLocaleLowerCase("vi")
            .includes(word),
        ) ||
        (config.scope !== "hanoi_domain" &&
          !HANOI_WORDS.some((word) =>
            article.title.toLocaleLowerCase("vi").includes(word),
          ))
      )
        rejected.notHanoiFlood += 1;
      else if (
        !classifyArticle(article, {
          requireHanoiTitle: config.scope !== "hanoi_domain",
        })
      )
        rejected.notIncident += 1;
      else articles.push(article);
    } catch (error) {
      errors.push({ url: candidate.url, message: error.message });
    }
    const wait = delayMs ?? config.delayMs ?? 500;
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return {
    source,
    discoveryUrl: config.sitemap || config.listing,
    pagesScanned: discovery.pagesScanned,
    candidates: candidates.length,
    rejected,
    articles,
    errors,
  };
};

const parseSourceSelection = (value = "vov") => {
  const names =
    value === "all"
      ? Object.keys(SOURCES)
      : value
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean);
  const unique = [...new Set(names)];
  const unknown = unique.filter((x) => !SOURCES[x]);
  if (unknown.length)
    throw new Error(`Nguồn không hỗ trợ: ${unknown.join(", ")}`);
  return unique;
};

// Crawler nhiều nguồn đồng thời
const crawlFloodSources = async ({ sources = ["vov"], ...options } = {}) => {
  const names = Array.isArray(sources)
    ? sources
    : parseSourceSelection(sources);
  const settled = await Promise.allSettled(
    names.map((source) => crawlFloodSource({ ...options, source })),
  );
  return settled.map((result, index) =>
    result.status === "fulfilled"
      ? result.value
      : {
          source: names[index],
          discoveryUrl:
            SOURCES[names[index]]?.sitemap || SOURCES[names[index]]?.listing,
          candidates: 0,
          articles: [],
          errors: [
            {
              url: null,
              message: result.reason?.message || String(result.reason),
            },
          ],
          failed: true,
        },
  );
};

export {
  SOURCES,
  classifyArticle,
  crawlFloodSource,
  crawlFloodSources,
  htmlLinks,
  parseArticle,
  parseSitemap,
  parseSourceSelection,
};
