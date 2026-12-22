import mongoose from "mongoose";

const adminAuditLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    actorEmail: { type: String, default: null, maxlength: 254 },
    method: { type: String, required: true, maxlength: 10 },
    path: { type: String, required: true, maxlength: 1000 },
    routeParams: { type: mongoose.Schema.Types.Mixed, default: {} },
    statusCode: { type: Number, required: true },
    outcome: {
      type: String,
      enum: ["success", "rejected", "failed"],
      required: true,
      index: true,
    },
    ip: { type: String, default: null, maxlength: 100 },
    userAgent: { type: String, default: null, maxlength: 500 },
    requestId: { type: String, default: null, maxlength: 200 },
    durationMs: { type: Number, required: true, min: 0 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);

adminAuditLogSchema.index({ createdAt: -1 });
adminAuditLogSchema.index({ actorId: 1, createdAt: -1 });

export default mongoose.model("AdminAuditLog", adminAuditLogSchema);
