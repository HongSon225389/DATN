import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import healthRoutes from "./routes/healthRoutes.js";
import errorMiddleware from "./middlewares/errorMiddleware.js";
import floodRoutes from "./routes/floodRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import adminFloodRoutes from "./routes/adminFloodRoutes.js";
import placeRoutes from "./routes/placeRoutes.js";
import floodReportRoutes from "./routes/floodReportRoutes.js";
import adminFloodReportRoutes from "./routes/adminFloodReportRoutes.js";
import adminUserRoutes from "./routes/adminUserRoutes.js";
import routingRoutes from "./routes/routingRoutes.js";
import adminAvoidanceRoutes from "./routes/adminAvoidanceRoutes.js";
import adminSourceArticleRoutes from "./routes/adminSourceArticleRoutes.js";
import adminTrafficRoutes from "./routes/adminTrafficRoutes.js";
import {
  adminMutationLimiter,
  auditAdminMutation,
} from "./middlewares/adminSecurityMiddleware.js";

const app = express();

// Cấu hình chung.
app.disable("x-powered-by");

// Middleware.
app.use(helmet());

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
  }),
);

app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

// Routes.
// API công khai.
app.use("/api/health", healthRoutes);
app.use("/api/flood-events", floodRoutes);
app.use("/api/auth", authRoutes);
// Giới hạn và ghi nhật ký mọi thao tác thay đổi dữ liệu dưới /api/admin.
app.use("/api/admin", adminMutationLimiter, auditAdminMutation);
app.use("/api/admin/flood-events", adminFloodRoutes);

app.use("/api/places", placeRoutes);
app.use("/api/flood-reports", floodReportRoutes);
app.use("/api/admin/flood-reports", adminFloodReportRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/routing", routingRoutes);
app.use("/api/admin/routing-avoidances", adminAvoidanceRoutes);
app.use("/api/admin/source-articles", adminSourceArticleRoutes);
app.use("/api/admin/traffic-events", adminTrafficRoutes);

// Xử lý đường dẫn không tồn tại và lỗi.
// Phải đặt sau các routes.
app.use(errorMiddleware.notFound);
app.use(errorMiddleware.errorHandler);

export default app;
