import mongoose from "mongoose";
import TrafficEvent from "../models/TrafficEvent.js";
import SourceArticle from "../models/SourceArticle.js";

const bad = (res, message) => res.status(400).json({ message });

const serialize = (item) => ({ id: item._id, ...item, _id: undefined });

const list = async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const filter = req.query.published === "true" ? { isPublished: true } : req.query.published === "false" ? { isPublished: false } : {};
    if (req.query.q) filter.$text = { $search: String(req.query.q).slice(0, 200) };
    const [data, total] = await Promise.all([
      TrafficEvent.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      TrafficEvent.countDocuments(filter),
    ]);
    res.set("Cache-Control", "no-store");
    return res.json({ data: data.map(serialize), pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (error) { return next(error); }
};

const create = async (req, res, next) => {
  try {
    const { title, description, start, end, corridorWidthMeters, direction, timeMultiplier, severity, vehicleTypes, validFrom, validUntil, evidence, sourceArticleId, publish } = req.body || {};
    const points = [start, end].map((p) => Array.isArray(p) ? p.map(Number) : []); const width = Number(corridorWidthMeters); const multiplier = Number(timeMultiplier);
    if (typeof title !== "string" || !title.trim()) return bad(res, "Cần nhập tên điểm tắc nghẽn");
    if (!points.every((p) => p.length === 2 && p.every(Number.isFinite)) || points[0].every((n, i) => n === points[1][i])) return bad(res, "Cần chọn hai điểm đầu và cuối khác nhau");
    if (!Number.isFinite(width) || width < 5 || width > 200) return bad(res, "Độ rộng hành lang phải từ 5 đến 200 m");
    if (!["both", "forward", "reverse"].includes(direction)) return bad(res, "Chiều ảnh hưởng không hợp lệ");
    if (!Number.isFinite(multiplier) || multiplier < 1.05 || multiplier > 10) return bad(res, "Hệ số thời gian phải từ 1,05 đến 10");
    const from = new Date(validFrom); const until = new Date(validUntil);
    if (Number.isNaN(from.getTime()) || Number.isNaN(until.getTime()) || until <= from) return bad(res, "Khoảng thời gian hiệu lực không hợp lệ");
    if (typeof evidence !== "string" || !evidence.trim()) return bad(res, "Cần nhập căn cứ xác nhận tắc nghẽn");
    const profiles = Array.isArray(vehicleTypes) ? [...new Set(vehicleTypes)] : [];
    if (!profiles.length || !profiles.every((v) => ["car", "motorcycle", "walking"].includes(v))) return bad(res, "Phương tiện không hợp lệ");
    if (sourceArticleId) {
      if (!mongoose.isObjectIdOrHexString(sourceArticleId)) return bad(res, "Mã bài nguồn không hợp lệ");
      const source = await SourceArticle.findById(sourceArticleId).lean();
      if (!source) return res.status(404).json({ message: "Không tìm thấy bài nguồn" });
    }
    const event = await TrafficEvent.create({
      title: title.trim(), description: String(description || "").trim(), location: { type: "LineString", coordinates: points },
      corridorWidthMeters: width, direction, timeMultiplier: multiplier, severity, vehicleTypes: profiles, validFrom: from, validUntil: until,
      evidence: evidence.trim(), sourceArticleId: sourceArticleId || null, isPublished: publish === true,
      publishedAt: publish === true ? new Date() : null, createdBy: req.user._id, updatedBy: req.user._id,
    });
    return res.status(201).json({ message: event.isPublished ? "Đã đăng điểm tắc nghẽn" : "Đã lưu bản nháp", data: serialize(event.toObject()) });
  } catch (error) { return next(error); }
};

const publish = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !Number.isInteger(req.body?.revision)) return bad(res, "Mã hoặc phiên bản không hợp lệ");
    const event = await TrafficEvent.findById(req.params.id);
    if (!event) return res.status(404).json({ message: "Không tìm thấy điểm tắc nghẽn" });
    if (event.revision !== req.body.revision) return res.status(409).json({ message: "Dữ liệu đã thay đổi, vui lòng tải lại" });
    event.isPublished = true; event.publishedAt = new Date(); event.updatedBy = req.user._id; await event.save();
    return res.json({ message: "Đã đăng điểm tắc nghẽn" });
  } catch (error) { if (error.name === "VersionError") return res.status(409).json({ message: "Dữ liệu đã thay đổi" }); return next(error); }
};

const end = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !Number.isInteger(req.body?.revision)) return bad(res, "Mã hoặc phiên bản không hợp lệ");
    const event = await TrafficEvent.findById(req.params.id);
    if (!event) return res.status(404).json({ message: "Không tìm thấy điểm tắc nghẽn" });
    if (event.revision !== req.body.revision) return res.status(409).json({ message: "Dữ liệu đã thay đổi, vui lòng tải lại" });
    event.endedAt = new Date(); event.isPublished = false; event.updatedBy = req.user._id; await event.save();
    return res.json({ message: "Đã kết thúc ảnh hưởng tắc nghẽn" });
  } catch (error) { return next(error); }
};

export default { list, create, publish, end };
