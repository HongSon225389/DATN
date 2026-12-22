import { rateLimit } from "express-rate-limit";

import AdminAuditLog from "../models/AdminAuditLog.js";

const positiveInteger = (name, fallback) => {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

export const adminMutationLimiter = rateLimit({
  windowMs: positiveInteger("ADMIN_RATE_LIMIT_WINDOW_MS", 15 * 60_000),
  limit: positiveInteger("ADMIN_RATE_LIMIT_MAX", 60),
  skip: (req) => ["GET", "HEAD", "OPTIONS"].includes(req.method),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    message: "Có quá nhiều thao tác quản trị. Vui lòng thử lại sau",
  },
});

const safeRouteParams = (params) =>
  Object.fromEntries(
    Object.entries(params || {})
      .filter(([, value]) => ["string", "number"].includes(typeof value))
      .map(([key, value]) => [key.slice(0, 100), String(value).slice(0, 300)]),
  );

export const auditAdminMutation = (req, res, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const startedAt = Date.now();

  res.once("finish", () => {
    const statusCode = res.statusCode;
    const outcome = statusCode < 400
      ? "success"
      : statusCode < 500
        ? "rejected"
        : "failed";
    // Không ghi request body, token hoặc header Authorization vào audit log.
    AdminAuditLog.create({
      actorId: req.user?._id || null,
      actorEmail: req.user?.email || null,
      method: req.method,
      path: req.originalUrl.split("?")[0].slice(0, 1000),
      routeParams: safeRouteParams(req.params),
      statusCode,
      outcome,
      ip: req.ip?.slice(0, 100) || null,
      userAgent: req.get("user-agent")?.slice(0, 500) || null,
      requestId: req.get("x-request-id")?.slice(0, 200) || null,
      durationMs: Date.now() - startedAt,
    }).catch((error) => {
      console.error("Không ghi được nhật ký admin:", error.message);
    });
  });

  return next();
};
