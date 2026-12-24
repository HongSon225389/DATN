import mongoose from "mongoose";

import FloodEvent from "../models/FloodEvent.js";
import FloodObservation from "../models/FloodObservation.js";
import FloodReport from "../models/FloodReport.js";
import getCloudinary from "../config/cloudinary.js";

const RECEDED_VISIBLE_MS = 24 * 60 * 60 * 1000;

const buildPublicPipeline = ({ mode, id, now }) => {
  const filter = {
    regionCode: "HN",
    isPublished: true,
    isDeleted: { $ne: true },
    publishedAt: {
      $type: "date",
      $lte: now,
    },
  };

  if (mode) {
    filter.dataMode = mode;
  }

  if (id) {
    filter._id = new mongoose.Types.ObjectId(id);
  }

  const cutoff = new Date(now.getTime() - RECEDED_VISIBLE_MS);

  return [
    {
      $match: filter,
    },

    // Lấy đúng bản ghi tình trạng mới nhất của chính điểm này.
    {
      $lookup: {
        from: FloodObservation.collection.name,
        let: {
          observationId: "$latestObservationId",
          eventId: "$_id",
        },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$_id", "$$observationId"] },
                  { $eq: ["$floodEventId", "$$eventId"] },
                ],
              },
              publishedAt: {
                $type: "date",
                $lte: now,
              },
            },
          },
          {
            $project: {
              status: 1,
              trend: 1,
              depthMinCm: 1,
              depthMaxCm: 1,
              sourceType: 1,
              reportId: 1,
              publishedAt: 1,
            },
          },
        ],
        as: "publicObservation",
      },
    },

    {
      $unwind: "$publicObservation",
    },

    {
      $lookup: {
        from: FloodReport.collection.name,
        let: { reportId: "$publicObservation.reportId", eventId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ["$_id", "$$reportId"] },
                  { $eq: ["$floodEventId", "$$eventId"] },
                ],
              },
              status: "approved",
            },
          },
          { $project: { "images.width": 1, "images.height": 1 } },
        ],
        as: "publicEvidence",
      },
    },

    {
      $match: {
        $or: [
          // Dữ liệu lịch sử không áp dụng thời hạn 24 giờ.
          {
            dataMode: "historical",
            "publicObservation.status": {
              $in: ["flooded", "receded"],
            },
          },

          // Điểm hiện tại vẫn đang ngập thì tiếp tục hiển thị.
          {
            dataMode: "current",
            "publicObservation.status": "flooded",
          },

          // Đã rút chỉ hiển thị trong 24 giờ sau lần công bố này.
          {
            dataMode: "current",
            "publicObservation.status": "receded",
            $expr: {
              $and: [
                {
                  $gt: [
                    { $ifNull: ["$lastStatusPublishedAt", "$publicObservation.publishedAt"] },
                    cutoff,
                  ],
                },
                {
                  $lte: [
                    { $ifNull: ["$lastStatusPublishedAt", "$publicObservation.publishedAt"] },
                    now,
                  ],
                },
              ],
            },
          },
        ],
      },
    },

    {
      $sort: {
        lastStatusPublishedAt: -1,
        _id: -1,
      },
    },

    {
      $project: {
        code: 1,
        regionCode: 1,
        title: 1,
        address: 1,
        location: 1,
        dataMode: 1,
        publishedAt: 1,
        lastStatusPublishedAt: 1,
        publicObservation: 1,
        publicEvidence: 1,
      },
    },
  ];
};

const formatFloodEvent = (event) => {
  const observation = event.publicObservation;

  return {
    id: event._id,
    code: event.code,
    regionCode: event.regionCode,
    title: event.title,
    address: event.address ?? null,
    location: event.location,
    dataMode: event.dataMode,

    publishedAt: event.publishedAt,
    lastStatusPublishedAt: event.lastStatusPublishedAt,

    latestObservation: {
      status: observation.status,
      trend: observation.trend ?? "unknown",
      depthMinCm: observation.depthMinCm ?? null,
      depthMaxCm: observation.depthMaxCm ?? null,
      sourceType: observation.sourceType,
      publishedAt: observation.publishedAt,
    },
    evidenceImages: (event.publicEvidence?.[0]?.images ?? []).map((image, index) => ({
      index,
      width: image.width,
      height: image.height,
    })),
  };
};

// GET /api/flood-events/:id/images/:index
const getFloodEventImage = async (req, res, next) => {
  try {
    const { id, index } = req.params;
    if (!mongoose.isObjectIdOrHexString(id) || !/^[0-2]$/.test(index)) {
      return res.status(400).json({ message: "Thông tin ảnh không hợp lệ" });
    }

    const [event] = await FloodEvent.aggregate([
      ...buildPublicPipeline({ id, now: new Date() }),
      { $limit: 1 },
    ]);
    const reportId = event?.publicObservation?.reportId;
    if (!reportId) {
      return res.status(404).json({ message: "Điểm ngập không có ảnh hiện trường đã duyệt" });
    }

    const report = await FloodReport.findOne({
      _id: reportId,
      floodEventId: event._id,
      status: "approved",
    }).select("images").lean();
    const image = report?.images?.[Number(index)];
    if (!image) return res.status(404).json({ message: "Không tìm thấy ảnh" });

    const downloadUrl = getCloudinary().utils.private_download_url(
      image.storageKey,
      "webp",
      {
        resource_type: "image",
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 60,
      },
    );
    const upstream = await fetch(downloadUrl, {
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    if (!upstream.ok) {
      return res.status(502).json({ message: "Chưa tải được ảnh hiện trường" });
    }

    res.set({
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": 'inline; filename="flood-evidence.webp"',
    });
    return res.status(200).send(Buffer.from(await upstream.arrayBuffer()));
  } catch (error) {
    if (error.name === "TimeoutError") {
      return res.status(504).json({ message: "Tải ảnh quá thời gian" });
    }
    return next(error);
  }
};

// GET /api/flood-events
const getFloodEvents = async (req, res, next) => {
  try {
    const mode = req.query.mode ?? "current";

    if (typeof mode !== "string" || !["current", "historical"].includes(mode)) {
      return res.status(400).json({
        message: "mode chỉ nhận current hoặc historical",
      });
    }

    const events = await FloodEvent.aggregate([
      ...buildPublicPipeline({
        mode,
        now: new Date(),
      }),
      { $limit: 101 },
    ]);

    // Kết quả thay đổi theo thời gian kể cả khi database không đổi.
    res.set("Cache-Control", "no-store");

    return res.status(200).json({
      count: Math.min(events.length, 100),
      truncated: events.length > 100,
      data: events.slice(0, 100).map(formatFloodEvent),
    });
  } catch (error) {
    return next(error);
  }
};

// GET /api/flood-events/:id
const getFloodEventById = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!mongoose.isObjectIdOrHexString(id)) {
      return res.status(400).json({
        message: "ID địa điểm ngập không hợp lệ",
      });
    }

    const [event] = await FloodEvent.aggregate([
      ...buildPublicPipeline({
        id,
        now: new Date(),
      }),
      { $limit: 1 },
    ]);

    res.set("Cache-Control", "no-store");

    if (!event) {
      return res.status(404).json({
        message: "Địa điểm không còn hiển thị hoặc chưa được công bố",
      });
    }

    return res.status(200).json({
      data: formatFloodEvent(event),
    });
  } catch (error) {
    return next(error);
  }
};

export default {
  getFloodEvents,
  getFloodEventById,
  getFloodEventImage,
};
