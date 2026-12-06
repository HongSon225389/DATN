import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyTrafficArticle,
  discoverArticleLinks,
  parseTrafficArticle,
} from "../src/services/trafficCrawlerService.js";

test("accept a Hanoi congestion article", () => {
  const result = classifyTrafficArticle({
    title: "Hà Nội ùn tắc kéo dài trên đường Nguyễn Trãi",
    summary: "Dòng phương tiện nhích từng mét trong giờ cao điểm.",
  });
  assert.equal(result.matched, true);
  assert.equal(result.informationType, "traffic_report");
});

test("discover and de-duplicate VOV article links from a listing", () => {
  const config = {
    hosts: ["vovgiaothong.vn"],
    articlePath: /^\/(news|newsaudio)\//,
  };
  const links = discoverArticleLinks(`
    <a href="/newsaudio/ha-noi-un-tac-d1.html">A</a>
    <a href="https://vovgiaothong.vn/news/ha-noi-un-tac-d2.amp">B</a>
    <a href="https://example.com/news/not-allowed.html">C</a>
  `, "https://vovgiaothong.vn/giao-thong/", config);
  assert.deepEqual(links, [
    "https://vovgiaothong.vn/newsaudio/ha-noi-un-tac-d1.html",
    "https://vovgiaothong.vn/news/ha-noi-un-tac-d2.amp",
  ]);
});

test("accept Hanoi evidence in the summary when the title omits the city", () => {
  const result = classifyTrafficArticle({
    title: "Xén dải phân cách, cửa ngõ phía Nam bớt ùn tắc",
    summary: "Khu vực phía Nam Hà Nội đã giảm áp lực giao thông.",
  });
  assert.equal(result.matched, true);
});

test("use article content as Hanoi evidence only for a verified seed", () => {
  const article = {
    title: "Thêm đôi mắt giúp người dân tránh ùn tắc",
    summary: "Hệ thống màn hình cung cấp thông tin theo thời gian thực.",
    content: "Người tham gia giao thông tại Hà Nội có thể lựa chọn lộ trình khác.",
  };
  assert.equal(classifyTrafficArticle(article).matched, false);
  assert.equal(classifyTrafficArticle(article, { allowContentHanoi: true }).matched, true);
});

test("reject congestion outside Hanoi", () => {
  const result = classifyTrafficArticle({
    title: "TP.HCM ùn tắc kéo dài",
    summary: "Nhiều tuyến đường đông phương tiện.",
  });
  assert.equal(result.matched, false);
});

test("separate long-term traffic analysis from a current incident", () => {
  const result = classifyTrafficArticle({
    title: "Hà Nội triển khai giải pháp giảm ùn tắc giao thông",
    summary: "Kế hoạch giảm ùn tắc giao thông giai đoạn 2026-2030.",
  });
  assert.equal(result.matched, true);
  assert.equal(result.informationType, "traffic_analysis");
});

test("reject a project bottleneck that is unrelated to congestion", () => {
  const result = classifyTrafficArticle({
    title: "Vành đai 4 – Vùng Thủ đô: Không để điểm nghẽn níu chân dự án",
    summary: "Dự án đang gặp khó khăn về vốn, vật liệu và nhân lực.",
    content: "Bài liên quan phía cuối trang có nhắc tới ùn tắc giao thông.",
  });
  assert.equal(result.matched, false);
});

test("parse raw traffic evidence and location hints", () => {
  const article = parseTrafficArticle(`
    <html><head>
      <meta property="og:title" content="Hà Nội ùn tắc kéo dài trên đường Nguyễn Trãi">
      <meta property="article:published_time" content="2026-11-30T08:00:00+07:00">
    </head><body>
      <p>Giao thông trên đường Nguyễn Trãi đang ùn tắc kéo dài do xảy ra va chạm.</p>
      <p>Dòng phương tiện phải nhích từng mét qua khu vực nút giao Khuất Duy Tiến.</p>
      <p>Danh mục gốc - 1 giờ trước</p>
      <p>Một bài liên quan không thuộc nội dung đang xem.</p>
    </body></html>
  `, "https://vovgiaothong.vn/news/example", "VOV Giao thông");
  assert.equal(article.informationType, "traffic_report");
  assert.match(article.content, /Nguyễn Trãi/);
  assert.doesNotMatch(article.content, /bài liên quan/);
  assert.equal(article.suggestedLocations.length, 1);
  assert.equal(article.reviewStatus, "pending");
});
