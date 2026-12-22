const MAX_TILE_RETRIES = 2;

export const retryTile = ({ tile }) => {
  if (!tile) return;
  const retryCount = Number.parseInt(tile.dataset.tileRetryCount || "0", 10);
  if (retryCount >= MAX_TILE_RETRIES) return;
  tile.dataset.tileRetryCount = String(retryCount + 1);
  const delay = 800 * (retryCount + 1);
  window.setTimeout(() => {
    if (!tile.isConnected || !tile.src) return;
    const url = new URL(tile.src, window.location.href);
    url.searchParams.set("tile_retry", String(retryCount + 1));
    tile.src = url.toString();
  }, delay);
};
