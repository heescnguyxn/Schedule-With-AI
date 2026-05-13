const express = require("express");
const router = express.Router();
const { dbPoolPromise } = require("../config/database");
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET;

const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(" ")[1];
  if (!token)
    return res.status(401).json({ success: false, message: "Không có token" });

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch (err) {
    return res
      .status(403)
      .json({ success: false, message: "Token không hợp lệ" });
  }
};

const PRIORITY_COLORS = {
  1: "#34D399",
  2: "#60A5FA",
  3: "#FBBF24",
  4: "#F87171",
};

// GET tất cả lịch trình
router.get("/events", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh,
        lt.MaCongViec,
        lt.UserID,
        lt.TieuDe AS LichTrinhTieuDe,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe AS CongViecTieuDe,
        cv.MoTa,
        cv.MucDoUuTien,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE lt.UserID = ?
      ORDER BY lt.GioBatDau DESC`,
      [userId]
    );

    const events = rows.map((event) => {
      const title = event.CongViecTieuDe || event.LichTrinhTieuDe || "Không có tiêu đề";

      return {
        id: event.MaLichTrinh,
        MaLichTrinh: event.MaLichTrinh,
        MaCongViec: event.MaCongViec,
        UserID: event.UserID,
        title: title,
        TieuDe: title,
        start: event.GioBatDau ? new Date(event.GioBatDau).toISOString() : null,
        end: event.GioKetThuc ? new Date(event.GioKetThuc).toISOString() : null,
        GioBatDau: event.GioBatDau,
        GioKetThuc: event.GioKetThuc,
        DaHoanThanh: !!event.DaHoanThanh,
        GhiChu: event.GhiChu || "",
        AI_DeXuat: !!event.AI_DeXuat,
        NgayTao: event.LichTrinhNgayTao,
        backgroundColor: event.MauSac || "#60A5FA",
        borderColor: event.MauSac || "#60A5FA",
        textColor: "#FFFFFF",
        extendedProps: {
          note: event.GhiChu || "",
          completed: !!event.DaHoanThanh,
          aiSuggested: !!event.AI_DeXuat,
          taskId: event.MaCongViec || null,
          description: event.MoTa || "",
          priority: event.MucDoUuTien || 2,
          priorityColor: event.MauSac || "#60A5FA",
        },
      };
    });

    res.json({ success: true, data: events });
  } catch (error) {
    console.error("Lỗi load lịch:", error);
    res.status(500).json({ success: false, message: "Lỗi server khi tải lịch trình", error: error.message });
  }
});

// GET lịch trình trong khoảng thời gian
router.get("/range", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { start, end } = req.query;

    if (!start || !end) {
      return res.status(400).json({ success: false, message: "Thiếu tham số start hoặc end" });
    }

    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh,
        lt.MaCongViec,
        lt.UserID,
        lt.TieuDe AS LichTrinhTieuDe,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe AS CongViecTieuDe,
        cv.MoTa,
        cv.MucDoUuTien,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE lt.UserID = ? AND lt.GioBatDau >= ? AND lt.GioBatDau <= ?
      ORDER BY lt.GioBatDau ASC`,
      [userId, start, end]
    );

    const events = rows.map((event) => {
      const title = event.CongViecTieuDe || event.LichTrinhTieuDe || "Không có tiêu đề";

      return {
        id: event.MaLichTrinh,
        MaLichTrinh: event.MaLichTrinh,
        MaCongViec: event.MaCongViec,
        title: title,
        start: event.GioBatDau,
        end: event.GioKetThuc,
        GioBatDau: event.GioBatDau,
        GioKetThuc: event.GioKetThuc,
        DaHoanThanh: !!event.DaHoanThanh,
        GhiChu: event.GhiChu || "",
        AI_DeXuat: !!event.AI_DeXuat,
        backgroundColor: event.MauSac || "#60A5FA",
        borderColor: event.MauSac || "#60A5FA",
        textColor: "#FFFFFF",
        extendedProps: {
          note: event.GhiChu || "",
          completed: !!event.DaHoanThanh,
          aiSuggested: !!event.AI_DeXuat,
          taskId: event.MaCongViec || null,
          description: event.MoTa || "",
          priority: event.MucDoUuTien || 2,
        },
      };
    });

    res.json({ success: true, data: events });
  } catch (error) {
    console.error("Lỗi load lịch theo range:", error);
    res.status(500).json({ success: false, message: "Lỗi server" });
  }
});

// GET events do AI đề xuất
router.get("/ai-events", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh,
        lt.MaCongViec,
        lt.UserID,
        lt.TieuDe AS LichTrinhTieuDe,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe AS CongViecTieuDe,
        cv.MoTa,
        cv.MucDoUuTien,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#8B5CF6'
        END AS MauSac
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE lt.UserID = ? AND lt.AI_DeXuat = 1
      ORDER BY lt.GioBatDau ASC`,
      [userId]
    );

    const events = rows.map((event) => {
      const title = event.CongViecTieuDe || event.LichTrinhTieuDe || "AI Đề xuất";

      return {
        id: event.MaLichTrinh,
        MaLichTrinh: event.MaLichTrinh,
        MaCongViec: event.MaCongViec,
        title: title,
        start: event.GioBatDau,
        end: event.GioKetThuc,
        GioBatDau: event.GioBatDau,
        GioKetThuc: event.GioKetThuc,
        DaHoanThanh: !!event.DaHoanThanh,
        GhiChu: event.GhiChu || "",
        AI_DeXuat: true,
        backgroundColor: event.MauSac || "#8B5CF6",
        borderColor: event.MauSac || "#8B5CF6",
        textColor: "#FFFFFF",
        extendedProps: {
          note: event.GhiChu || "",
          completed: !!event.DaHoanThanh,
          aiSuggested: true,
          taskId: event.MaCongViec || null,
          description: event.MoTa || "",
          priority: event.MucDoUuTien || null,
        },
      };
    });

    res.json({ success: true, data: events });
  } catch (error) {
    console.error("Lỗi load AI events:", error);
    res.status(500).json({ success: false, message: "Lỗi server khi tải AI events" });
  }
});

// POST – tạo sự kiện
router.post("/events", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const d = req.body;

    if (!d.TieuDe || !d.GioBatDau) {
      return res.status(400).json({ success: false, message: "Thiếu thông tin bắt buộc" });
    }

    const pool = await dbPoolPromise;

    const [result] = await pool.execute(
      `INSERT INTO LichTrinh (
        UserID, MaCongViec, TieuDe,
        GioBatDau, GioKetThuc,
        DaHoanThanh, GhiChu, AI_DeXuat, NgayTao
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
      [
        userId,
        d.MaCongViec || null,
        d.TieuDe,
        new Date(d.GioBatDau),
        d.GioKetThuc ? new Date(d.GioKetThuc) : null,
        d.DaHoanThanh ? 1 : 0,
        d.GhiChu || null,
        d.AI_DeXuat ? 1 : 0
      ]
    );

    if (d.MaCongViec) {
      await pool.execute(
        `UPDATE CongViec SET TrangThaiThucHien = 1 WHERE MaCongViec = ? AND UserID = ?`,
        [d.MaCongViec, userId]
      );
    }

    res.json({
      success: true,
      eventId: result.insertId,
      message: "Tạo sự kiện thành công",
    });
  } catch (error) {
    console.error("Lỗi tạo lịch:", error);
    res.status(500).json({ success: false, message: "Lỗi server khi tạo sự kiện", error: error.message });
  }
});

// PUT – cập nhật sự kiện
router.put("/events/:id", authenticateToken, async (req, res) => {
  try {
    const pool = await dbPoolPromise;
    const d = req.body;
    const updates = [];
    const params = [];

    if (d.title !== undefined) { updates.push("TieuDe = ?"); params.push(d.title); }
    if (d.note !== undefined) { updates.push("GhiChu = ?"); params.push(d.note); }
    if (d.start !== undefined) { updates.push("GioBatDau = ?"); params.push(new Date(d.start)); }
    if (d.end !== undefined) { updates.push("GioKetThuc = ?"); params.push(d.end ? new Date(d.end) : null); }
    if (d.completed !== undefined) { updates.push("DaHoanThanh = ?"); params.push(d.completed ? 1 : 0); }

    if (updates.length === 0) return res.status(400).json({ success: false, message: "Không có gì để cập nhật" });

    params.push(req.params.id, req.userId);
    const query = `UPDATE LichTrinh SET ${updates.join(", ")} WHERE MaLichTrinh = ? AND UserID = ?`;

    await pool.execute(query, params);

    res.json({ success: true, message: "Cập nhật sự kiện thành công" });
  } catch (error) {
    console.error("Lỗi cập nhật:", error);
    res.status(500).json({ success: false, message: "Lỗi server khi cập nhật sự kiện" });
  }
});

// DELETE – xoá event
router.delete("/events/:id", authenticateToken, async (req, res) => {
  try {
    const pool = await dbPoolPromise;
    await pool.execute(
      `DELETE FROM LichTrinh WHERE MaLichTrinh = ? AND UserID = ?`,
      [req.params.id, req.userId]
    );
    res.json({ success: true, message: "Xóa sự kiện thành công" });
  } catch (error) {
    console.error("Lỗi xóa:", error);
    res.status(500).json({ success: false, message: "Lỗi server khi xóa sự kiện" });
  }
});

module.exports = router;
