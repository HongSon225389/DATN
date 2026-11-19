import express from "express";

import routingController from "../controllers/routingController.js";

const router = express.Router();

router.get("/", routingController.getRoute);

export default router;
