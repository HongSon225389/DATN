import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { extractTrafficCandidates } from "../src/services/trafficCandidateExtractor.js";

const valueOf = (name, fallback) => {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : fallback;
};

const main = async () => {
  const inputPath = path.resolve(valueOf("--input", "../data/traffic-articles.json"));
  const outputPath = path.resolve(valueOf("--output", "../data/traffic-candidates.json"));
  const payload = JSON.parse(await readFile(inputPath, "utf8"));
  const articles = Array.isArray(payload) ? payload : payload.articles;
  if (!Array.isArray(articles)) throw new Error("File đầu vào phải là mảng hoặc có trường articles");

  const candidates = extractTrafficCandidates(articles);
  const result = {
    generatedAt: new Date().toISOString(),
    sourceFile: inputPath,
    totalArticles: articles.length,
    actionable: candidates.filter((candidate) => candidate.actionable).length,
    invalidContent: candidates.filter((candidate) => candidate.eventKind === "invalid_content").length,
    candidates,
  };
  await writeFile(outputPath, `${JSON.stringify(result, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    output: outputPath,
    totalArticles: result.totalArticles,
    actionable: result.actionable,
    invalidContent: result.invalidContent,
    kinds: Object.fromEntries(candidates.reduce((counts, candidate) => {
      counts.set(candidate.eventKind, (counts.get(candidate.eventKind) || 0) + 1);
      return counts;
    }, new Map())),
  }, null, 2));
};

main().catch((error) => {
  console.error("Trích xuất ứng viên giao thông thất bại:", error.message);
  process.exitCode = 1;
});
