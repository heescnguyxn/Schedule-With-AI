const express = require("express");
const router = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { dbPoolPromise } = require("../config/database");

router.use(authenticateToken);

router.get("/events", async (req, res) => {
  try {
    const userId = req.user.UserID;
    console.log(`📅 Fetching events for user: ${userId}`);

    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh AS ID,
        lt.MaCongViec,
        lt.UserID,
        lt.GioBatDau AS ThoiGianBatDau,
        lt.GioKetThuc AS ThoiGianKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe,
        cv.MoTa,
        cv.NgayTao AS CongViecNgayTao,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      LEFT JOIN LoaiCongViec lc ON cv.MaLoai = lc.MaLoai
      WHERE lt.UserID = ? AND lt.AI_DeXuat = 0
      ORDER BY lt.GioBatDau ASC`,
      [userId]
    );

    console.log(` Found ${rows.length} events for user ${userId}`);

    const events = rows.map((ev) => {
      const eventData = {
        ID: ev.ID || 0,
        title: ev.TieuDe || "Không có tiêu đề",
        TieuDe: ev.TieuDe || "Không có tiêu đề",
        start: ev.ThoiGianBatDau ? new Date(ev.ThoiGianBatDau).toISOString() : new Date().toISOString(),
        end: ev.ThoiGianKetThuc ? new Date(ev.ThoiGianKetThuc).toISOString() : null,
        ThoiGianBatDau: ev.ThoiGianBatDau,
        ThoiGianKetThuc: ev.ThoiGianKetThuc,
        backgroundColor: ev.MauSac || "#3788d8",
        MaMau: ev.MauSac || "#3788d8",
        extendedProps: {
          note: ev.GhiChu || "",
          completed: !!ev.DaHoanThanh,
          aiSuggested: !!ev.AI_DeXuat,
          taskId: ev.MaCongViec || null,
          description: ev.MoTa || "",
          created: ev.CongViecNgayTao || ev.LichTrinhNgayTao,
        },
      };
      return eventData;
    });

    res.json({ success: true, data: events });
  } catch (error) {
    console.error("Error fetching events:", error);
    res.status(500).json({ success: false, message: "Lỗi khi tải lịch trình", error: error.message });
  }
});

router.post("/events", async (req, res) => {
  try {
    const userId = req.user.UserID;
    const { MaCongViec, GioBatDau, GioKetThuc, GhiChu, AI_DeXuat = false } = req.body;

    if (!GioBatDau) {
      return res.status(400).json({ success: false, message: "Thiếu thông tin bắt buộc" });
    }

    const startDate = new Date(GioBatDau);
    const endDate = GioKetThuc ? new Date(GioKetThuc) : null;

    if (isNaN(startDate.getTime())) {
      return res.status(400).json({ success: false, message: "Định dạng ngày bắt đầu không hợp lệ" });
    }

    const pool = await dbPoolPromise;

    const [result] = await pool.execute(
      `INSERT INTO LichTrinh (
        MaCongViec, UserID, GioBatDau, GioKetThuc, 
        DaHoanThanh, GhiChu, AI_DeXuat, NgayTao
      ) VALUES (?, ?, ?, ?, 0, ?, ?, NOW())`,
      [MaCongViec || null, userId, startDate, endDate, GhiChu || null, AI_DeXuat ? 1 : 0]
    );

    if (MaCongViec) {
      await pool.execute(
        `UPDATE CongViec SET TrangThaiThucHien = 1 WHERE MaCongViec = ? AND UserID = ?`,
        [MaCongViec, userId]
      );
    }

    res.json({
      success: true,
      data: { id: result.insertId, message: "Tạo sự kiện thành công" },
    });
  } catch (error) {
    console.error("Error creating event:", error);
    res.status(500).json({ success: false, message: "Lỗi tạo sự kiện", error: error.message });
  }
});

router.put("/events/:id", async (req, res) => {
  try {
    const userId = req.user.UserID;
    const eventId = req.params.id;
    const { ThoiGianBatDau, ThoiGianKetThuc, GhiChu, DaHoanThanh } = req.body;

    const startDate = ThoiGianBatDau ? new Date(ThoiGianBatDau) : null;
    const endDate = ThoiGianKetThuc ? new Date(ThoiGianKetThuc) : null;

    const pool = await dbPoolPromise;

    const updates = [];
    const params = [];

    if (startDate) { updates.push("GioBatDau = ?"); params.push(startDate); }
    if (endDate !== undefined) { updates.push("GioKetThuc = ?"); params.push(endDate); }
    if (DaHoanThanh !== undefined) { updates.push("DaHoanThanh = ?"); params.push(DaHoanThanh ? 1 : 0); }
    if (GhiChu !== undefined) { updates.push("GhiChu = ?"); params.push(GhiChu || null); }

    if (updates.length > 0) {
      params.push(eventId, userId);
      await pool.execute(
        `UPDATE LichTrinh SET ${updates.join(", ")} WHERE MaLichTrinh = ? AND UserID = ?`,
        params
      );
    }

    if (DaHoanThanh !== undefined) {
      const [eventResult] = await pool.execute(
        `SELECT MaCongViec FROM LichTrinh WHERE MaLichTrinh = ? AND UserID = ?`,
        [eventId, userId]
      );

      const MaCongViec = eventResult[0]?.MaCongViec;

      if (MaCongViec) {
        await pool.execute(
          `UPDATE CongViec SET TrangThaiThucHien = ? WHERE MaCongViec = ? AND UserID = ?`,
          [DaHoanThanh ? 2 : 1, MaCongViec, userId]
        );
      }
    }

    res.json({ success: true, message: "Cập nhật sự kiện thành công" });
  } catch (error) {
    console.error("Error updating event:", error);
    res.status(500).json({ success: false, message: "Lỗi cập nhật sự kiện", error: error.message });
  }
});

router.delete("/events/:id", async (req, res) => {
  try {
    const userId = req.user.UserID;
    const eventId = req.params.id;

    const pool = await dbPoolPromise;

    const [eventResult] = await pool.execute(
      `SELECT MaCongViec FROM LichTrinh WHERE MaLichTrinh = ? AND UserID = ?`,
      [eventId, userId]
    );

    const MaCongViec = eventResult[0]?.MaCongViec;

    await pool.execute(
      "DELETE FROM LichTrinh WHERE MaLichTrinh = ? AND UserID = ?",
      [eventId, userId]
    );

    if (MaCongViec) {
      await pool.execute(
        `UPDATE CongViec SET TrangThaiThucHien = 0 WHERE MaCongViec = ? AND UserID = ?`,
        [MaCongViec, userId]
      );
    }

    res.json({ success: true, message: "Xóa sự kiện thành công" });
  } catch (error) {
    console.error("Error deleting event:", error);
    res.status(500).json({ success: false, message: "Lỗi khi xóa sự kiện", error: error.message });
  }
});

router.get("/range", async (req, res) => {
  try {
    const userId = req.user.UserID;
    const { start, end } = req.query;

    const pool = await dbPoolPromise;

    if (!start || !end) {
      return res.status(400).json({ success: false, message: "Thiếu tham số start hoặc end" });
    }

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh,
        lt.MaCongViec,
        lt.UserID,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe,
        cv.MoTa,
        cv.NgayTao AS CongViecNgayTao,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      LEFT JOIN LoaiCongViec lc ON cv.MaLoai = lc.MaLoai
      WHERE lt.UserID = ? AND lt.AI_DeXuat = 0
      AND lt.GioBatDau >= ? AND lt.GioBatDau <= ?
      ORDER BY lt.GioBatDau ASC`,
      [userId, start, end]
    );

    res.json({ success: true, data: rows, count: rows.length });
  } catch (error) {
    console.error("Error fetching events by range:", error);
    res.status(500).json({ success: false, message: "Lỗi khi tải lịch trình", error: error.message });
  }
});

router.get("/ai-events", async (req, res) => {
  try {
    const userId = req.user.UserID;
    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh AS ID,
        lt.MaCongViec,
        lt.UserID,
        lt.GioBatDau AS ThoiGianBatDau,
        lt.GioKetThuc AS ThoiGianKetThuc,
        lt.DaHoanThanh,
        lt.GhiChu,
        lt.AI_DeXuat,
        lt.NgayTao AS LichTrinhNgayTao,
        cv.TieuDe,
        cv.MoTa,
        cv.NgayTao AS CongViecNgayTao,
        cv.MucDoUuTien,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#8B5CF6'
        END AS Color
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE lt.UserID = ? AND lt.AI_DeXuat = 1
      ORDER BY lt.GioBatDau ASC`,
      [userId]
    );

    const events = rows.map((ev) => {
      return {
        ID: ev.ID || 0,
        MaLichTrinh: ev.ID,
        TieuDe: ev.TieuDe || "AI Đề xuất",
        title: ev.TieuDe || "AI Đề xuất",
        GioBatDau: ev.ThoiGianBatDau,
        GioKetThuc: ev.ThoiGianKetThuc,
        ThoiGianBatDau: ev.ThoiGianBatDau,
        ThoiGianKetThuc: ev.ThoiGianKetThuc,
        DaHoanThanh: !!ev.DaHoanThanh,
        GhiChu: ev.GhiChu || "",
        AI_DeXuat: !!ev.AI_DeXuat,
        Color: ev.Color || "#8B5CF6",
        backgroundColor: ev.Color || "#8B5CF6",
        priority: ev.MucDoUuTien || 2,
        extendedProps: {
          note: ev.GhiChu || "",
          completed: !!ev.DaHoanThanh,
          aiSuggested: true,
          taskId: ev.MaCongViec || null,
          description: ev.MoTa || "",
          created: ev.CongViecNgayTao || ev.LichTrinhNgayTao,
        },
      };
    });

    res.json({ success: true, data: events });
  } catch (error) {
    console.error("Error fetching AI events:", error);
    res.status(500).json({ success: false, message: "Lỗi khi tải lịch trình AI", error: error.message });
  }
});

module.exports = router;
