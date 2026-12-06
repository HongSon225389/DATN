const normalize = (value = "") => value
  .normalize("NFC")
  .toLocaleLowerCase("vi")
  .replace(/\s+/g, " ")
  .trim();

const sentenceList = (value = "") => value
  .replace(/\r/g, "")
  .split(/\n+|(?<=[.!?])\s+/)
  .map((sentence) => sentence.replace(/\s+/g, " ").trim())
  .filter((sentence) => sentence.length >= 20);

const includesAny = (text, words) => words.some((word) => text.includes(word));

const CONDITION_WORDS = ["ùn tắc", "ùn ứ", "ách tắc", "tắc đường", "kẹt xe", "điểm nghẽn"];
const LOCATION_WORDS = [
  "đường", "phố", "nút giao", "ngã tư", "ngã ba", "cầu", "hầm",
  "vành đai", "cao tốc", "quốc lộ", "đoạn", "tuyến", "khu vực",
];

const classifyKind = ({ title = "", summary = "", content = "" }) => {
  const headline = normalize(`${title} ${summary}`);
  const text = normalize(`${headline} ${content}`);

  if (includesAny(headline, [
    "điều chỉnh giao thông", "phân luồng", "tổ chức giao thông mới",
    "cấm lưu thông", "hạn chế phương tiện", "hạn chế xe",
  ])) return "planned_restriction";

  if (includesAny(headline, ["trung tâm dữ liệu", "màn hình led", "camera giao thông", "ứng dụng ai"])) {
    return "traffic_technology";
  }

  // Chỉ coi là danh mục điểm nóng khi con số nằm ở tiêu đề/tóm tắt. Số liệu
  // tổng quan ở cuối một bài sự kiện không được lấn át nội dung chính.
  if (/\b\d+\s*[“\"]?(?:điểm nghẽn|điểm ùn tắc|điểm thường xuyên ùn tắc)/i.test(`${title} ${summary}`)) {
    return "hotspot_inventory";
  }

  if (/(?:các|những)\s+điểm\s+nghẽn/i.test(title)
    && /\b\d+\s*điểm/i.test(content)) {
    return "hotspot_inventory";
  }

  if (includesAny(headline, ["cần cân nhắc", "xén vỉa hè", "bài toán ùn tắc"])) {
    return "policy_analysis";
  }

  if (includesAny(text, ["hàng ngày", "thường xuyên ùn tắc", "giờ cao điểm", "mỗi ngày"])) {
    return "recurring_congestion";
  }

  if (includesAny(text, ["đang ùn tắc", "ùn tắc kéo dài", "giao thông tê liệt", "nhích từng mét"])) {
    return "live_incident";
  }

  if (includesAny(headline, ["bớt ùn tắc", "đã giảm ùn tắc", "đã xử lý", "phát huy hiệu quả"])) {
    return "resolved_or_improved";
  }

  return "policy_analysis";
};

const assessContentQuality = ({ title = "", summary = "", content = "" }) => {
  const body = normalize(content);
  const headline = normalize(`${title} ${summary}`);
  if (!body || body.length < 200) {
    return { status: "invalid", reasons: ["Nội dung quá ngắn hoặc bị lấy thiếu"] };
  }

  const headlineIsTraffic = includesAny(headline, CONDITION_WORDS);
  const bodyIsTraffic = includesAny(body, [...CONDITION_WORDS, "giao thông", "phương tiện"]);
  if (headlineIsTraffic && !bodyIsTraffic) {
    return { status: "invalid", reasons: ["Nội dung không khớp chủ đề giao thông của tiêu đề"] };
  }

  const firstTrafficIndex = ["ùn tắc", "giao thông", "phương tiện"]
    .map((word) => body.indexOf(word))
    .filter((index) => index >= 0)
    .sort((a, b) => a - b)[0];
  if (headlineIsTraffic && firstTrafficIndex > 1500) {
    return { status: "mixed", reasons: ["Phần đầu bài không khớp chủ đề; có thể đã lấy lẫn nội dung"] };
  }
  return { status: "valid", reasons: [] };
};

const extractSchedule = (text) => {
  const schedules = [];
  const timePattern = /(?:từ\s*)?(\d{1,2})\s*(?:giờ|h|:)(\d{2})?\s*(?:đến|[-–—])\s*(\d{1,2})\s*(?:giờ|h|:)(\d{2})?/gi;
  for (const match of text.matchAll(timePattern)) {
    schedules.push({
      rawText: match[0],
      startTime: `${match[1].padStart(2, "0")}:${(match[2] || "00").padStart(2, "0")}`,
      endTime: `${match[3].padStart(2, "0")}:${(match[4] || "00").padStart(2, "0")}`,
    });
  }
  return schedules.slice(0, 10);
};

const extractEffectiveDates = (text) => [...text.matchAll(/(?:từ\s+ngày\s+)?(\d{1,2}\/\d{1,2}(?:\/\d{4})?)/gi)]
  .map((match) => match[0])
  .slice(0, 10);

const extractEvidence = (article) => {
  const sentences = sentenceList(`${article.summary || ""}\n${article.content || ""}`);
  const locationEvidence = sentences.filter((sentence) => {
    const normalized = normalize(sentence);
    return includesAny(normalized, LOCATION_WORDS)
      && includesAny(normalized, [...CONDITION_WORDS, "rào chắn", "phân luồng", "một chiều", "hai chiều", "thu hẹp"]);
  });
  const directionEvidence = sentences.filter((sentence) => includesAny(normalize(sentence), [
    "theo hướng", "hướng từ", "chiều từ", "đi từ", "đến", "một chiều", "hai chiều",
  ]));
  return {
    locationEvidence: [...new Set([...(article.suggestedLocations || []), ...locationEvidence])].slice(0, 20),
    directionEvidence: [...new Set(directionEvidence)].slice(0, 10),
  };
};

const extractCauses = (text) => {
  const normalized = normalize(text);
  const rules = {
    construction: ["thi công", "rào chắn", "công trường"],
    bottleneck: ["nút thắt", "điểm nghẽn", "thu hẹp lòng đường"],
    traffic_organization: ["tổ chức giao thông", "điểm quay đầu", "đèn tín hiệu"],
    excessive_demand: ["lưu lượng", "mật độ", "quá tải", "phương tiện gia tăng"],
    illegal_parking: ["dừng đỗ", "đỗ xe", "chiếm dụng lòng đường"],
    collision_or_incident: ["tai nạn", "va chạm", "sự cố"],
    weather: ["mưa", "ngập"],
  };
  return Object.entries(rules)
    .filter(([, words]) => includesAny(normalized, words))
    .map(([cause]) => cause);
};

const actionableKinds = new Set(["live_incident", "recurring_congestion", "planned_restriction"]);

const extractTrafficCandidate = (article, articleIndex = null) => {
  const contentQuality = assessContentQuality(article);
  const eventKind = contentQuality.status === "invalid" ? "invalid_content" : classifyKind(article);
  const text = `${article.title || ""}\n${article.summary || ""}\n${article.content || ""}`;
  const evidence = extractEvidence(article);
  const hasLocation = evidence.locationEvidence.length > 0;
  const actionable = contentQuality.status !== "invalid" && actionableKinds.has(eventKind) && hasLocation;
  const confidence = contentQuality.status === "invalid"
    ? "low"
    : actionable && evidence.directionEvidence.length ? "high"
      : hasLocation ? "medium" : "low";

  return {
    sourceArticleIndex: articleIndex,
    sourceUrl: article.url,
    title: article.title,
    eventKind,
    contentQuality,
    actionable,
    requiresReview: true,
    confidence,
    publishedAt: article.publishedAt || null,
    schedules: extractSchedule(text),
    effectiveDateEvidence: extractEffectiveDates(text),
    causes: extractCauses(text),
    vehicleTypes: /xe buýt|xe bus/i.test(text) ? ["bus"] : [],
    locationEvidence: evidence.locationEvidence,
    directionEvidence: evidence.directionEvidence,
    mapping: {
      coordinates: null,
      osmWayIds: [],
      graphEdgeIds: [],
      status: hasLocation ? "pending_geocoding" : "missing_location",
    },
  };
};

const extractTrafficCandidates = (articles = []) => articles.map((article, index) => (
  extractTrafficCandidate(article, index + 1)
));

export {
  assessContentQuality,
  classifyKind,
  extractTrafficCandidate,
  extractTrafficCandidates,
};
