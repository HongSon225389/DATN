import mongoose from "mongoose";

const trafficEventSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, trim: true, maxlength: 2000, default: "" },
  location: {
    type: { type: String, enum: ["LineString"], default: "LineString", required: true },
    coordinates: {
      type: [[Number]], required: true,
      validate: {
        validator: (v) => Array.isArray(v) && v.length === 2 && v.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
          && p[0] >= 105.2 && p[0] <= 106.1 && p[1] >= 20.5 && p[1] <= 21.5)
          && (v[0][0] !== v[1][0] || v[0][1] !== v[1][1]),
        message: "Cần hai điểm đầu và cuối khác nhau trong khu vực Hà Nội",
      },
    },
  },
  corridorWidthMeters: { type: Number, required: true, min: 5, max: 200, default: 25 },
  direction: { type: String, enum: ["both", "forward", "reverse"], default: "both" },
  timeMultiplier: { type: Number, required: true, min: 1.05, max: 1000, default: 1.5 },
  severity: { type: String, enum: ["slow", "congested", "severe"], default: "congested" },
  vehicleTypes: {
    type: [{ type: String, enum: ["car", "motorcycle", "walking"] }],
    default: ["car", "motorcycle"],
    validate: { validator: (v) => v.length > 0 && v.length === new Set(v).size, message: "Phương tiện không hợp lệ" },
  },
  validFrom: { type: Date, required: true, default: Date.now },
  validUntil: { type: Date, required: true },
  isPublished: { type: Boolean, default: false },
  publishedAt: { type: Date, default: null },
  sourceArticleId: { type: mongoose.Schema.Types.ObjectId, ref: "SourceArticle", default: null },
  evidence: { type: String, required: true, trim: true, maxlength: 2000 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  endedAt: { type: Date, default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deleteReason: { type: String, trim: true, maxlength: 500, default: "" },
}, {
  timestamps: true,
  collection: "trafficEvents",
  versionKey: "revision",
  optimisticConcurrency: true,
});

trafficEventSchema.pre("validate", function () {
  if (this.validFrom instanceof Date && this.validUntil instanceof Date && this.validUntil <= this.validFrom) {
    this.invalidate("validUntil", "Thời điểm kết thúc phải sau thời điểm bắt đầu");
  }
  if (this.isPublished && !this.publishedAt) this.publishedAt = new Date();
  if (!this.isPublished) this.publishedAt = null;
});

trafficEventSchema.index({ location: "2dsphere" });
trafficEventSchema.index({ title: "text", description: "text" });
trafficEventSchema.index({ isDeleted: 1, isPublished: 1, endedAt: 1, validFrom: 1, validUntil: 1, vehicleTypes: 1 });

export default mongoose.model("TrafficEvent", trafficEventSchema);
