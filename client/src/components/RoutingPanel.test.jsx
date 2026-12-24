import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import routingService from "../services/routingService";
import RoutingPanel from "./RoutingPanel";

vi.mock("../services/routingService", () => ({
  default: { findRoute: vi.fn() },
}));

const props = (overrides = {}) => ({
  start: [105.835, 21.0285],
  end: [105.845, 21.0385],
  pickMode: null,
  onPickMode: vi.fn(),
  onClear: vi.fn(),
  onRoute: vi.fn(),
  onStartPlace: vi.fn(),
  onEndPlace: vi.fn(),
  ...overrides,
});

describe("RoutingPanel", () => {
  beforeEach(() => routingService.findRoute.mockReset());
  afterEach(cleanup);

  test("form chỉ cho gửi khi có đủ điểm đầu và điểm cuối", () => {
    const { rerender } = render(<RoutingPanel {...props({ end: null })} />);
    expect(screen.getByRole("button", { name: /tìm đường/i })).toBeDisabled();
    rerender(<RoutingPanel {...props()} />);
    expect(screen.getByRole("button", { name: /tìm đường/i })).toBeEnabled();
  });

  test("gửi đúng lựa chọn và hiển thị kết quả", async () => {
    const user = userEvent.setup();
    const route = {
      state: "found",
      length_m: 1500,
      base_time_seconds: 600,
      flood_overlay: false,
    };
    routingService.findRoute.mockResolvedValue(route);
    const componentProps = props();
    render(<RoutingPanel {...componentProps} />);

    await user.selectOptions(screen.getByLabelText(/phương tiện/i), "motorcycle");
    await user.selectOptions(screen.getByLabelText(/ưu tiên/i), "time");
    await user.click(screen.getByRole("button", { name: /^tìm đường$/i }));

    await waitFor(() => expect(routingService.findRoute).toHaveBeenCalledWith(
      expect.objectContaining({ profile: "motorcycle", weight: "time" }),
    ));
    expect(await screen.findByText(/đã tìm thấy tuyến/i)).toBeInTheDocument();
    expect(componentProps.onRoute).toHaveBeenCalledWith(route);
  });

  test.each([
    ["search_limit", /đạt giới hạn xử lý/i],
    ["snap_not_found", /không tìm thấy đường đi/i],
    ["no_route", /không tìm thấy đường đi/i],
  ])("hiển thị thông báo cho trạng thái %s", async (state, message) => {
    routingService.findRoute.mockResolvedValue({ state });
    render(<RoutingPanel {...props()} />);
    await userEvent.click(screen.getByRole("button", { name: /^tìm đường$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
  });

});
