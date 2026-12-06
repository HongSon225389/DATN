import express from "express";
import adminTrafficController from "../controllers/adminTrafficController.js";
import authMiddleware from "../middlewares/authMiddleware.js";

const router = express.Router();
router.use(authMiddleware.protect, authMiddleware.adminOnly);
router.get("/", adminTrafficController.list);
router.post("/", adminTrafficController.create);
router.post("/:id/publish", adminTrafficController.publish);
router.post("/:id/end", adminTrafficController.end);
export default router;
