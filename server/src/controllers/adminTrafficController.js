import mongoose from "mongoose";
import TrafficEvent from "../models/TrafficEvent.js";
import SourceArticle from "../models/SourceArticle.js";

const bad = (res, message) => res.status(400).json({ message });
const serialize = (value) => {
  const item = value?.toObject ? value.toObject() : value;
  const { _id, ...data } = item;
  return { id: String(_id), ...data };
};
const findActive = (id) => TrafficEvent.findOne({ _id: id, isDeleted: { $ne: true } });

const parse = (body = {}) => ({
  title: String(body.title || "").trim(),
  description: String(body.description || "").trim(),
  points: [body.start, body.end].map((point) => Array.isArray(point) ? point.map(Number) : []),
  corridorWidthMeters: Number(body.corridorWidthMeters),
  direction: body.direction,
  timeMultiplier: Number(body.timeMultiplier),
  severity: body.severity,
  vehicleTypes: Array.isArray(body.vehicleTypes) ? [...new Set(body.vehicleTypes)] : [],
  validFrom: new Date(body.validFrom),
  validUntil: new Date(body.validUntil),
  evidence: String(body.evidence || "").trim(),
  sourceArticleId: body.sourceArticleId || null,
});

const validate = async (data, res) => {
  if (!data.title) return bad(res, "Cần nhập tên đoạn tắc nghẽn");
  if (!data.points.every((p) => p.length === 2 && p.every(Number.isFinite)) || data.points[0].every((n, i) => n === data.points[1][i])) return bad(res, "Cần chọn hai điểm đầu và cuối khác nhau");
  if (!Number.isFinite(data.corridorWidthMeters) || data.corridorWidthMeters < 5 || data.corridorWidthMeters > 200) return bad(res, "Độ rộng hành lang phải từ 5 đến 200 m");
  if (!["both", "forward", "reverse"].includes(data.direction)) return bad(res, "Chiều ảnh hưởng không hợp lệ");
  if (!Number.isFinite(data.timeMultiplier) || data.timeMultiplier < 1.05 || data.timeMultiplier > 1000) return bad(res, "Hệ số thời gian phải từ 1,05 đến 1.000");
  if (!["slow", "congested", "severe"].includes(data.severity)) return bad(res, "Mức độ không hợp lệ");
  if (!data.vehicleTypes.length || !data.vehicleTypes.every((v) => ["car", "motorcycle", "walking"].includes(v))) return bad(res, "Phương tiện không hợp lệ");
  if (Number.isNaN(data.validFrom.getTime()) || Number.isNaN(data.validUntil.getTime()) || data.validUntil <= data.validFrom) return bad(res, "Khoảng thời gian hiệu lực không hợp lệ");
  if (!data.evidence) return bad(res, "Cần nhập căn cứ xác nhận tắc nghẽn");
  if (data.sourceArticleId) {
    if (!mongoose.isObjectIdOrHexString(data.sourceArticleId)) return bad(res, "Mã bài nguồn không hợp lệ");
    if (!(await SourceArticle.exists({ _id: data.sourceArticleId }))) return res.status(404).json({ message: "Không tìm thấy bài nguồn" });
  }
  return null;
};

const apply = (event, data, userId) => {
  Object.assign(event, {
    title: data.title, description: data.description,
    location: { type: "LineString", coordinates: data.points },
    corridorWidthMeters: data.corridorWidthMeters, direction: data.direction,
    timeMultiplier: data.timeMultiplier, severity: data.severity,
    vehicleTypes: data.vehicleTypes, validFrom: data.validFrom, validUntil: data.validUntil,
    evidence: data.evidence, sourceArticleId: data.sourceArticleId, updatedBy: userId,
  });
};

const list = async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const filter = { isDeleted: { $ne: true } };
    if (req.query.published === "true") filter.isPublished = true;
    if (req.query.published === "false") filter.isPublished = false;
    if (["slow", "congested", "severe"].includes(req.query.severity)) filter.severity = req.query.severity;
    if (req.query.q) filter.$text = { $search: String(req.query.q).slice(0, 200) };
    const [items, total] = await Promise.all([
      TrafficEvent.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      TrafficEvent.countDocuments(filter),
    ]);
    res.set("Cache-Control", "no-store");
    return res.json({ data: items.map(serialize), pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } });
  } catch (error) { return next(error); }
};

const getById = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return bad(res, "Mã sự kiện không hợp lệ");
    const event = await findActive(req.params.id).lean();
    if (!event) return res.status(404).json({ message: "Không tìm thấy đoạn tắc nghẽn" });
    return res.json({ data: serialize(event) });
  } catch (error) { return next(error); }
};

const create = async (req, res, next) => {
  try {
    const data = parse(req.body); const invalid = await validate(data, res); if (invalid) return invalid;
    const event = new TrafficEvent({ createdBy: req.user._id }); apply(event, data, req.user._id);
    event.isPublished = req.body?.publish === true; event.publishedAt = event.isPublished ? new Date() : null;
    await event.save();
    return res.status(201).json({ message: event.isPublished ? "Đã đăng đoạn tắc nghẽn" : "Đã lưu bản nháp", data: serialize(event) });
  } catch (error) { return next(error); }
};

const update = async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !Number.isInteger(req.body?.revision)) return bad(res, "Mã hoặc phiên bản không hợp lệ");
    const event = await findActive(req.params.id); if (!event) return res.status(404).json({ message: "Không tìm thấy đoạn tắc nghẽn" });
    if (event.revision !== req.body.revision) return res.status(409).json({ message: "Dữ liệu đã thay đổi, vui lòng tải lại" });
    const data = parse(req.body); const invalid = await validate(data, res); if (invalid) return invalid;
    apply(event, data, req.user._id); await event.save();
    return res.json({ message: "Đã cập nhật đoạn tắc nghẽn", data: serialize(event) });
  } catch (error) { if (error.name === "VersionError") return res.status(409).json({ message: "Dữ liệu đã thay đổi" }); return next(error); }
};

const changeState = (action) => async (req, res, next) => {
  try {
    if (!mongoose.isObjectIdOrHexString(req.params.id) || !Number.isInteger(req.body?.revision)) return bad(res, "Mã hoặc phiên bản không hợp lệ");
    const event = await findActive(req.params.id); if (!event) return res.status(404).json({ message: "Không tìm thấy đoạn tắc nghẽn" });
    if (event.revision !== req.body.revision) return res.status(409).json({ message: "Dữ liệu đã thay đổi, vui lòng tải lại" });
    if (action === "publish") { event.isPublished = true; event.endedAt = null; event.publishedAt = new Date(); }
    if (action === "end") { event.endedAt = new Date(); event.isPublished = false; }
    if (action === "remove") { event.isDeleted = true; event.deletedAt = new Date(); event.deletedBy = req.user._id; event.deleteReason = String(req.body.reason || "").trim(); event.isPublished = false; }
    event.updatedBy = req.user._id; await event.save();
    const messages = { publish: "Đã đăng đoạn tắc nghẽn", end: "Đã kết thúc ảnh hưởng tắc nghẽn", remove: "Đã xóa đoạn tắc nghẽn" };
    return res.json({ message: messages[action], data: action === "remove" ? undefined : serialize(event) });
  } catch (error) { if (error.name === "VersionError") return res.status(409).json({ message: "Dữ liệu đã thay đổi" }); return next(error); }
};

export default { list, getById, create, update, publish: changeState("publish"), end: changeState("end"), remove: changeState("remove") };
