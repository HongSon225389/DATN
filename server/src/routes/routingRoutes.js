import express from "express";
import { rateLimit } from "express-rate-limit";

import routingController from "../controllers/routingController.js";

const router = express.Router();

const positiveInteger = (name, fallback) => {
  const value = Number.parseInt(process.env[name] || "", 10);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

const routingLimiter = rateLimit({
  windowMs: positiveInteger("ROUTING_RATE_LIMIT_WINDOW_MS", 60_000),
  limit: positiveInteger("ROUTING_RATE_LIMIT_MAX", 30),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    message: "Bạn gửi quá nhiều yêu cầu tìm đường. Vui lòng thử lại sau",
  },
});

router.get("/", routingLimiter, routingController.getRoute);

export default router;
