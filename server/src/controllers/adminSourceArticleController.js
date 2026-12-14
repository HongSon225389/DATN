import mongoose from "mongoose";

import SourceArticle from "../models/SourceArticle.js";

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const formatArticle = (article) => ({
  id: String(article._id),
  url: article.url,
  title: article.title,
  publisher: article.publisher,
  summary: article.summary,
  publishedAt: article.publishedAt,
  collectedAt: article.collectedAt,
  collectionMethod: article.collectionMethod,
  informationType: article.informationType,
  suggestedLocations: Array.isArray(article.suggestedLocations) ? article.suggestedLocations : [],
  processingStatus: article.processingStatus,
  processingError: article.processingError,
  reviewStatus: article.reviewStatus,
  reviewNote: article.reviewNote,
  reviewedAt: article.reviewedAt,
  revision: article.revision,
});

const list = async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 10));
    const status = typeof req.query.status === "string" ? req.query.status : "";
    const type = typeof req.query.type === "string" ? req.query.type : "";
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 200) : "";
    const filter = {};

    if (status) {
      if (!["pending", "accepted", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Trạng thái duyệt không hợp lệ" });
      }
      filter.reviewStatus = status;
    }
    if (type) {
      if (!["flood", "traffic"].includes(type)) {
        return res.status(400).json({ message: "Loại bài crawler không hợp lệ" });
      }
      filter.informationType = type === "traffic"
        ? { $in: ["traffic_report", "traffic_analysis"] }
        : { $nin: ["traffic_report", "traffic_analysis"] };
    }
    if (q) {
      const regex = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ title: regex }, { summary: regex }, { suggestedLocations: regex }];
    }

    const [articles, total] = await Promise.all([
      SourceArticle.find(filter).sort({ collectedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      SourceArticle.countDocuments(filter),
    ]);

    return res.json({
      data: articles.map(formatArticle),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return next(error);
  }
};

const review = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
      return res.status(400).json({ message: "ID bài nguồn không hợp lệ" });
    }
    const { status, note = "", revision } = req.body;
    if (!["accepted", "rejected"].includes(status)) {
      return res.status(400).json({ message: "Chỉ hỗ trợ chấp nhận hoặc từ chối" });
    }
    if (!Number.isInteger(revision) || revision < 0) {
      return res.status(400).json({ message: "Thiếu revision hợp lệ" });
    }
    if (typeof note !== "string" || note.length > 1000 || (status === "rejected" && !note.trim())) {
      return res.status(400).json({ message: "Từ chối cần lý do; ghi chú tối đa 1000 ký tự" });
    }

    const article = await SourceArticle.findOne({ _id: req.params.id, revision });
    if (!article) {
      return res.status(409).json({ message: "Bài đã thay đổi hoặc không tồn tại; hãy tải lại" });
    }
    article.reviewStatus = status;
    article.reviewedBy = req.user._id;
    article.reviewedAt = new Date();
    article.reviewNote = note.trim();
    await article.save();

    return res.json({
      message: status === "accepted" ? "Đã chấp nhận bài nguồn" : "Đã từ chối bài nguồn",
      data: formatArticle(article.toObject()),
    });
  } catch (error) {
    return next(error);
  }
};

export default { list, review };
