import { useEffect } from "react";
import { TileLayer, useMap } from "react-leaflet";
import { retryTile } from "./mapTileRetry";

export function MapLifecycleController() {
  const map = useMap();

  useEffect(() => {
    let frame = 0;
    let delayedRefresh = 0;
    const refresh = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        map.invalidateSize({ pan: false, debounceMoveend: true });
      });
    };
    const refreshAfterLayout = () => {
      refresh();
      window.clearTimeout(delayedRefresh);
      delayedRefresh = window.setTimeout(refresh, 250);
    };
    const container = map.getContainer();
    const observer = typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(refreshAfterLayout);
    observer?.observe(container);
    const onVisibility = () => {
      if (!document.hidden) refreshAfterLayout();
    };

    window.addEventListener("resize", refreshAfterLayout);
    window.addEventListener("orientationchange", refreshAfterLayout);
    window.addEventListener("pageshow", refreshAfterLayout);
    window.visualViewport?.addEventListener("resize", refreshAfterLayout);
    document.addEventListener("visibilitychange", onVisibility);
    container.addEventListener("transitionend", refreshAfterLayout);
    refreshAfterLayout();

    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      window.clearTimeout(delayedRefresh);
      window.removeEventListener("resize", refreshAfterLayout);
      window.removeEventListener("orientationchange", refreshAfterLayout);
      window.removeEventListener("pageshow", refreshAfterLayout);
      window.visualViewport?.removeEventListener("resize", refreshAfterLayout);
      document.removeEventListener("visibilitychange", onVisibility);
      container.removeEventListener("transitionend", refreshAfterLayout);
    };
  }, [map]);

  return null;
}

export function ResilientTileLayer(props) {
  return (
    <TileLayer
      keepBuffer={5}
      updateWhenIdle={false}
      referrerPolicy="strict-origin-when-cross-origin"
      {...props}
      eventHandlers={{
        ...props.eventHandlers,
        tileerror: (event) => {
          retryTile(event);
          props.eventHandlers?.tileerror?.(event);
        },
      }}
    />
  );
}
