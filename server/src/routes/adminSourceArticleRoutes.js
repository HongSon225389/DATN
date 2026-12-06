import express from "express";

import adminSourceArticleController from "../controllers/adminSourceArticleController.js";
import authMiddleware from "../middlewares/authMiddleware.js";

const router = express.Router();

router.use(authMiddleware.protect, authMiddleware.adminOnly);
router.get("/", adminSourceArticleController.list);
router.patch("/:id/review", adminSourceArticleController.review);

export default router;
