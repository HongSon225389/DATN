import assert from "node:assert/strict";
import test from "node:test";

import {
  assessContentQuality,
  classifyKind,
  extractTrafficCandidate,
} from "../src/services/trafficCandidateExtractor.js";

test("detect invalid mismatched article content", () => {
  const result = assessContentQuality({
    title: "Hà Nội thông báo ùn tắc tại nút giao",
    summary: "Hệ thống cảnh báo giao thông",
    content: "Tin đồn bỏ bảo hiểm xe máy bắt buộc đang được nhiều người quan tâm.",
  });
  assert.equal(result.status, "invalid");
});

test("classify a planned traffic restriction separately from congestion", () => {
  assert.equal(classifyKind({
    title: "Hà Nội điều chỉnh giao thông trên Vành đai 1",
    summary: "Tổ chức một chiều từ ngày 09/10/2026",
  }), "planned_restriction");
});

test("extract recurring congestion schedule, cause and evidence", () => {
  const candidate = extractTrafficCandidate({
    url: "https://example.test/article",
    title: "Hà Nội ùn tắc thường xuyên tại đường Nguyễn Trãi",
    summary: "Ùn tắc từ 6:30 đến 9:00 hàng ngày.",
    content: "Tại nút giao đường Nguyễn Trãi, phương tiện ùn tắc thường xuyên do điểm quay đầu và lưu lượng cao. Các xe đi theo hướng từ Định Công đến Hà Đông phải di chuyển chậm. Tình trạng này lặp lại vào giờ cao điểm hàng ngày, ảnh hưởng trực tiếp đến người đi đường và cần được kiểm tra trước khi áp dụng vào hệ thống tìm đường.",
    suggestedLocations: ["Nút giao đường Nguyễn Trãi thường xuyên ùn tắc."],
  });
  assert.equal(candidate.eventKind, "recurring_congestion");
  assert.equal(candidate.actionable, true);
  assert.deepEqual(candidate.schedules[0], {
    rawText: "từ 6:30 đến 9:00",
    startTime: "06:30",
    endTime: "09:00",
  });
  assert.ok(candidate.causes.includes("traffic_organization"));
  assert.ok(candidate.causes.includes("excessive_demand"));
  assert.equal(candidate.mapping.status, "pending_geocoding");
});
