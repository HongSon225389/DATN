import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/config/db.js";
import SourceArticle from "../src/models/SourceArticle.js";
import { crawlFloodSources, parseSourceSelection } from "../src/services/floodCrawlerService.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const valuesOf = (name) => process.argv
  .flatMap((value, index) => value === name ? [process.argv[index + 1]] : [])
  .filter(Boolean);

const main = async () => {
  const sourceInput = valueOf("--source", "vov");
  const sources = parseSourceSelection(sourceInput);
  const days = Number(valueOf("--days", "90"));
  const limit = Number(valueOf("--limit", "20"));
  const maxPages = Number(valueOf("--max-pages", "10"));
  const save = process.argv.includes("--save");
  const urls = valuesOf("--url");

  if (urls.length && sources.length !== 1) {
    throw new Error("--url chỉ dùng được khi chọn đúng một --source");
  }
  const results = await crawlFloodSources({ sources, days, limit, maxPages, urls });
  let inserted = 0;
  let existing = 0;

  if (save) {
    await connectDB();
    await SourceArticle.init();
    for (const article of results.flatMap((result) => result.articles)) {
      const { contentFingerprint, ...document } = article;
      const outcome = await SourceArticle.updateOne(
        { url: document.url },
        { $setOnInsert: document },
        { upsert: true },
      );
      if (outcome.upsertedCount) inserted += 1;
      else existing += 1;
    }
  }

  const candidates = results.reduce((sum, result) => sum + result.candidates, 0);
  const matched = results.reduce((sum, result) => sum + result.articles.length, 0);
  console.log(JSON.stringify({
    sources,
    candidates,
    matched,
    inserted,
    existing,
    saved: save,
    results: results.map((result) => ({
      source: result.source,
      discoveryUrl: result.discoveryUrl,
      pagesScanned: result.pagesScanned,
      candidates: result.candidates,
      matched: result.articles.length,
      rejected: result.rejected,
      failed: Boolean(result.failed),
      errors: result.errors,
    })),
    articles: results.flatMap((result) => result.articles).map(({ contentFingerprint, ...article }) => article),
    errors: results.flatMap((result) => result.errors.map((error) => ({ source: result.source, ...error }))),
  }, null, 2));
};

main()
  .catch((error) => {
    console.error("Crawler thất bại:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
