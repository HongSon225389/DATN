import assert from "node:assert/strict";
import test from "node:test";

import {
  SOURCES,
  classifyArticle,
  crawlFloodSource,
  htmlLinks,
  parseArticle,
  parseSourceSelection,
  parseSitemap,
} from "../src/services/floodCrawlerService.js";

test("parse sitemap entries", () => {
  const entries = parseSitemap(`
    <urlset><url>
      <loc>https://vovgiaothong.vn/news/test</loc>
      <lastmod>2026-11-20</lastmod>
    </url></urlset>
  `);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].url, "https://vovgiaothong.vn/news/test");
  assert.equal(entries[0].lastModified, "2026-11-20");
});

test("discover DMC article links that end with an HTML fragment", () => {
  const links = htmlLinks(`
    <a href="/chi-tiet-bai-viet-dtc/ha-noi-nhieu-tuyen-pho-ngap-sau-cd14704-32.html?lang=vi-VN#mcontent">
      Hà Nội ngập sâu
    </a>
  `, "https://dmc.gov.vn/tin-trong-nuoc-quoc-te-dtc-pt32.html?page=2", SOURCES.dmc);
  assert.deepEqual(links, [
    "https://dmc.gov.vn/chi-tiet-bai-viet-dtc/ha-noi-nhieu-tuyen-pho-ngap-sau-cd14704-32.html?lang=vi-VN",
  ]);
});

test("select all or multiple crawler sources", () => {
  assert.deepEqual(parseSourceSelection("vov,dmc,vov"), ["vov", "dmc"]);
  assert.deepEqual(parseSourceSelection("all"), ["vov", "hanoi", "nchmf", "dmc", "drainage"]);
  assert.throws(() => parseSourceSelection("unknown"), /không hỗ trợ/);
});

test("trusted Hanoi-only source can omit Hanoi from article title", () => {
  assert.equal(classifyArticle({
    title: "Còn 12 điểm úng ngập trên các tuyến phố chính",
    summary: "Nước đang rút tại nhiều khu vực.",
  }, { requireHanoiTitle: false }), true);
});

test("reject invalid pagination limit before making a request", async () => {
  await assert.rejects(
    crawlFloodSource({ source: "nchmf", maxPages: 0 }),
    /maxPages phải từ 1 đến 100/,
  );
});

test("parse a Hanoi flood article as pending source evidence", () => {
  const article = parseArticle(`
    <html><head><title>Hà Nội ngập sâu</title></head><body>
      <p class="standfirst">Hà Nội ghi nhận nhiều điểm ngập do mưa lớn.</p>
      <figcaption>Cảnh ngập tại đường Nguyễn Trãi.</figcaption>
    </body></html>
  `, "https://vovgiaothong.vn/news/test", "VOV Giao thông");

  assert.equal(classifyArticle(article), true);
  assert.equal(article.reviewStatus, "pending");
  assert.equal(article.collectionMethod, "automatic");
  assert.deepEqual(article.suggestedLocations, ["Cảnh ngập tại đường Nguyễn Trãi."]);
});

test("reject flood news outside Hanoi scope", () => {
  assert.equal(classifyArticle({
    title: "TP.HCM ngập sâu",
    summary: "Mưa lớn gây ngập nhiều tuyến đường.",
  }), false);
});

test("reject a Bangkok article even when its summary mentions Hanoi", () => {
  assert.equal(classifyArticle({
    title: "Ngập lụt Bangkok và bài toán giao thông đô thị",
    summary: "Bài viết có nội dung so sánh Bangkok với Hà Nội và các thủ đô khác.",
  }), false);
});

test("reject Hanoi organisation fundraising news about floods elsewhere", () => {
  assert.equal(classifyArticle({
    title: "Công ty Thoát nước Hà Nội quyên góp ủng hộ đồng bào miền Trung bị bão lũ",
    summary: "Hoạt động hỗ trợ người dân vùng thiên tai.",
  }, { requireHanoiTitle: false }), false);
});

test("reject general flood lessons without a current incident", () => {
  assert.equal(classifyArticle({
    title: "Hà Nội chia sẻ 4 bài học kinh nghiệm trong phòng chống úng ngập đô thị",
    summary: "Các chuyên gia trao đổi giải pháp dài hạn.",
  }, { requireHanoiTitle: false }), false);
});

test("accept a concrete Hanoi flood incident", () => {
  assert.equal(classifyArticle({
    title: "Hà Nội: Nhiều tuyến phố ngập sâu sau mưa lớn",
    summary: "Nước dâng khiến nhiều phương tiện di chuyển khó khăn.",
  }), true);
});
