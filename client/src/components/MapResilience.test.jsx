import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const container = document.createElement("div");
const map = {
  getContainer: vi.fn(() => container),
  invalidateSize: vi.fn(),
};

vi.mock("react-leaflet", () => ({
  TileLayer: () => null,
  useMap: () => map,
}));

import { MapLifecycleController } from "./MapResilience";
import { retryTile } from "./mapTileRetry";

beforeEach(() => {
  map.invalidateSize.mockClear();
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (callback) => window.setTimeout(callback, 0));
  vi.stubGlobal("cancelAnimationFrame", (id) => window.clearTimeout(id));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("bản đồ cập nhật kích thước khi resize, quay lại tab và đổi layout", () => {
  render(<MapLifecycleController />);
  act(() => vi.runOnlyPendingTimers());
  const initialCalls = map.invalidateSize.mock.calls.length;

  act(() => {
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("orientationchange"));
    window.dispatchEvent(new Event("pageshow"));
    document.dispatchEvent(new Event("visibilitychange"));
    container.dispatchEvent(new Event("transitionend"));
    vi.runOnlyPendingTimers();
  });
  expect(map.invalidateSize.mock.calls.length).toBeGreaterThan(initialCalls);
});

test("tile lỗi được thử tải lại có giới hạn", () => {
  const tile = {
    dataset: {},
    isConnected: true,
    src: "https://tile.openstreetmap.org/12/1/2.png",
  };
  retryTile({ tile });
  act(() => vi.runOnlyPendingTimers());
  expect(tile.src).toContain("tile_retry=1");
  retryTile({ tile });
  act(() => vi.runOnlyPendingTimers());
  expect(tile.src).toContain("tile_retry=2");
  retryTile({ tile });
  act(() => vi.runOnlyPendingTimers());
  expect(tile.dataset.tileRetryCount).toBe("2");
});
