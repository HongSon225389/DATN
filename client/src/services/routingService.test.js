import { afterEach, expect, test, vi } from "vitest";

import routingService from "./routingService";

const parameters = {
  profile: "car",
  start: [105.835, 21.0285],
  end: [105.845, 21.0385],
  weight: "time",
  avoidFlood: false,
  useTraffic: true,
  scheduleMode: "none",
  scheduleAt: "",
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("503 tạm thời được thử lại rồi trả kết quả", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ message: "Đang khởi động" }), { status: 503 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ state: "found" }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);

  const pending = routingService.findRoute(parameters);
  await vi.advanceTimersByTimeAsync(1_000);
  await expect(pending).resolves.toMatchObject({ state: "found" });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

test("503 kéo dài dừng sau ba lần và trả thông báo cho giao diện", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn().mockImplementation(async () =>
    new Response(
      JSON.stringify({ message: "Hệ thống tìm đường đang quá tải. Vui lòng thử lại sau" }),
      { status: 503 },
    ),
  );
  vi.stubGlobal("fetch", fetchMock);

  const pending = routingService.findRoute(parameters);
  const assertion = expect(pending).rejects.toThrow(/đang quá tải/i);
  await vi.advanceTimersByTimeAsync(2_000);
  await assertion;
  expect(fetchMock).toHaveBeenCalledTimes(3);
});
