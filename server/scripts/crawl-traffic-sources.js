import { writeFile } from "node:fs/promises";
import path from "node:path";

import dotenv from "dotenv";
import mongoose from "mongoose";

import connectDB from "../src/config/db.js";
import SourceArticle from "../src/models/SourceArticle.js";
import { crawlTrafficSource } from "../src/services/trafficCrawlerService.js";

dotenv.config({ path: new URL("../.env", import.meta.url), quiet: true });

const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const valuesOf = (name) =>
  process.argv
    .flatMap((value, index) =>
      value === name ? [process.argv[index + 1]] : [],
    )
    .filter(Boolean);

const main = async () => {
  const source = valueOf("--source", "vov");
  const days = Number(valueOf("--days", "365"));
  const limit = Number(valueOf("--limit", "20"));
  const output = valueOf("--output", "");
  const save = process.argv.includes("--save");
  const verbose = process.argv.includes("--verbose");
  const urls = valuesOf("--url");
  const result = await crawlTrafficSource({ source, days, limit, urls });
  let inserted = 0;
  let existing = 0;

  if (save) {
    await connectDB();
    await SourceArticle.init();
    for (const article of result.articles) {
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

  const payload = {
    source,
    candidates: result.candidates,
    matched: result.articles.length,
    inserted,
    existing,
    saved: save,
    discoveryUrl: result.discoveryUrl,
    pagesScanned: result.pagesScanned,
    rejected: result.rejected,
    articles: result.articles.map(
      ({ contentFingerprint, ...article }) => article,
    ),
    errors: result.errors,
  };
  const serialized = JSON.stringify(payload, null, 2);
  if (output) {
    const outputPath = path.resolve(output);
    await writeFile(outputPath, `${serialized}\n`, "utf8");
    payload.output = outputPath;
  }
  const terminalPayload = verbose
    ? payload
    : {
        ...payload,
        articles: payload.articles.map((article) => ({
          url: article.url,
          title: article.title,
          publisher: article.publisher,
          publishedAt: article.publishedAt,
          informationType: article.informationType,
          suggestedLocationCount: article.suggestedLocations.length,
          contentLength: article.content.length,
          reviewStatus: article.reviewStatus,
        })),
      };
  console.log(JSON.stringify(terminalPayload, null, 2));
};

main()
  .catch((error) => {
    console.error("Crawler giao thông thất bại:", error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
