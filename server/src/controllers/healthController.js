import mongoose from "mongoose";

const routerBaseUrl = () => (
  process.env.ROUTER_BASE_URL || "http://127.0.0.1:8777"
).replace(/\/+$/, "");

const checkRouter = async () => {
  const timeoutMs = Number(process.env.ROUTER_HEALTH_TIMEOUT_MS || 3000);
  try {
    const response = await fetch(`${routerBaseUrl()}/api/info`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    return {
      ready: response.ok,
      status: response.ok ? "ready" : `http_${response.status}`,
    };
  } catch (error) {
    return {
      ready: false,
      status: error.name === "TimeoutError" ? "timeout" : "unreachable",
    };
  }
};

const readinessPayload = async () => {
  const databaseReady = mongoose.connection.readyState === 1;
  const router = await checkRouter();
  const ready = databaseReady && router.ready;

  return {
    ready,
    body: {
      status: ready ? "ready" : "not_ready",
      service: "hanoi-flood-routing-api",
      dependencies: {
        database: databaseReady ? "connected" : "disconnected",
        router: router.status,
      },
      timestamp: new Date().toISOString(),
    },
  };
};

// GET /api/health/live
const getLiveness = (req, res) => res.status(200).json({
  status: "alive",
  service: "hanoi-flood-routing-api",
  timestamp: new Date().toISOString(),
});

// GET /api/health và GET /api/health/ready
const getReadiness = async (req, res, next) => {
  try {
    const { ready, body } = await readinessPayload();
    return res.status(ready ? 200 : 503).json(body);
  } catch (error) {
    return next(error);
  }
};

const getHealth = getReadiness;

export default {
  getHealth,
  getLiveness,
  getReadiness,
};
