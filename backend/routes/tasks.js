const express = require("express");
const router = express.Router();
const { dbPoolPromise } = require("../config/database");
const jwt = require("jsonwebtoken");
const JWT_SECRET = process.env.JWT_SECRET;

// Mapping trạng thái
const STATUS_MAP = {
  pending: 0,
  in_progress: 1,
  "in-progress": 1,
  completed: 2,
  cancelled: 3,
  canceled: 3,
};

// Mapping màu theo độ ưu tiên
const PRIORITY_COLORS = {
  1: "#34D399", // Xanh lá - Thấp
  2: "#60A5FA", // Xanh lam - Trung bình (mặc định)
  3: "#FBBF24", // Vàng - Cao
  4: "#F87171", // Đỏ - Rất cao
};

// Middleware xác thực JWT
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

// GET /api/tasks - Lấy danh sách công việc
router.get("/", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { status } = req.query;

    const pool = await dbPoolPromise;
    let query = `
      SELECT 
        cv.MaCongViec AS ID,
        cv.UserID,
        cv.MaLoai,
        cv.TieuDe,
        cv.MoTa,
        cv.Tag,
        cv.CoThoiGianCoDinh,
        cv.GioBatDauCoDinh,
        cv.GioKetThucCoDinh,
        cv.LapLai,
        cv.TrangThaiThucHien,
        cv.NgayTao,
        cv.ThoiGianUocTinh,
        cv.MucDoUuTien,
        cv.MucDoPhucTap,
        cv.MucDoTapTrung,
        cv.ThoiDiemThichHop,
        cv.LuongTheoGio,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac,
        lc.TenLoai
      FROM CongViec cv
      LEFT JOIN LoaiCongViec lc ON cv.MaLoai = lc.MaLoai
      WHERE cv.UserID = ?
    `;
    const params = [userId];

    if (status) {
      const statusNumber = STATUS_MAP[status.toLowerCase()];
      if (statusNumber !== undefined) {
        query += ` AND cv.TrangThaiThucHien = ?`;
        params.push(statusNumber);
      }
    }

    query += ` ORDER BY cv.NgayTao DESC`;
    const [rows] = await pool.execute(query, params);

    const tasks = rows.map((task) => {
      return {
        ...task,
        MauSac: PRIORITY_COLORS[task.MucDoUuTien] || "#60A5FA",
        CoThoiGianCoDinh: !!task.CoThoiGianCoDinh // mysql tinyint(1) return 0/1
      };
    });

    res.json({
      success: true,
      data: tasks,
    });
  } catch (error) {
    console.error("Lỗi lấy công việc:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi server",
    });
  }
});

// POST /api/tasks - Tạo công việc mới
router.post("/", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const d = req.body;

    if (!d.TieuDe?.trim()) {
      return res.status(400).json({
        success: false,
        message: "Tiêu đề là bắt buộc",
      });
    }

    let gioBatDauCoDinh = null;
    let gioKetThucCoDinh = null;
    let thoiGianUocTinh = parseInt(d.ThoiGianUocTinh) || 60;

    if (d.CoThoiGianCoDinh && d.GioBatDauCoDinh) {
      gioBatDauCoDinh = new Date(d.GioBatDauCoDinh);

      if (isNaN(gioBatDauCoDinh.getTime())) {
        return res.status(400).json({
          success: false,
          message: "Ngày giờ bắt đầu không hợp lệ",
        });
      }

      if (d.GioKetThucCoDinh) {
        gioKetThucCoDinh = new Date(d.GioKetThucCoDinh);
        if (isNaN(gioKetThucCoDinh.getTime())) {
          return res.status(400).json({
            success: false,
            message: "Giờ kết thúc không hợp lệ",
          });
        }
      } else {
        const durationMinutes = d.ThoiGianUocTinh ? parseInt(d.ThoiGianUocTinh) : 60;
        gioKetThucCoDinh = new Date(gioBatDauCoDinh.getTime() + durationMinutes * 60000);
        thoiGianUocTinh = durationMinutes;
      }
    }

    const pool = await dbPoolPromise;
    const [result] = await pool.execute(
      `INSERT INTO CongViec (
        UserID, MaLoai, TieuDe, MoTa, Tag,
        CoThoiGianCoDinh, GioBatDauCoDinh, GioKetThucCoDinh, LapLai,
        TrangThaiThucHien, NgayTao, ThoiGianUocTinh,
        MucDoUuTien, MucDoPhucTap, MucDoTapTrung,
        ThoiDiemThichHop, LuongTheoGio
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?, ?, ?)`,
      [
        userId,
        d.MaLoai || null,
        d.TieuDe.trim(),
        d.MoTa || "",
        d.Tag || "",
        d.CoThoiGianCoDinh ? 1 : 0,
        gioBatDauCoDinh,
        gioKetThucCoDinh,
        d.LapLai || null,
        0, // TrangThaiThucHien
        thoiGianUocTinh,
        parseInt(d.MucDoUuTien) || 2,
        parseInt(d.MucDoPhucTap) || null,
        parseInt(d.MucDoTapTrung) || null,
        d.ThoiDiemThichHop || null,
        parseFloat(d.LuongTheoGio) || 0
      ]
    );

    const [rows] = await pool.execute(
      "SELECT * FROM CongViec WHERE MaCongViec = ?",
      [result.insertId]
    );

    const createdTask = rows[0];
    const responseTask = {
      ...createdTask,
      ID: createdTask.MaCongViec,
      MauSac: PRIORITY_COLORS[createdTask.MucDoUuTien] || "#60A5FA",
      CoThoiGianCoDinh: !!createdTask.CoThoiGianCoDinh
    };

    res.status(201).json({
      success: true,
      data: responseTask,
      message: "Tạo công việc thành công",
    });
  } catch (error) {
    console.error("Lỗi tạo công việc:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi server khi tạo công việc",
      error: process.env.NODE_ENV === "development" ? error.message : undefined,
    });
  }
});

router.get("/:id", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const taskId = parseInt(req.params.id);

    if (isNaN(taskId)) {
      return res.status(400).json({
        success: false,
        message: "ID không hợp lệ",
      });
    }

    const pool = await dbPoolPromise;
    const [rows] = await pool.execute(
      `SELECT 
        cv.MaCongViec AS ID,
        cv.UserID,
        cv.MaLoai,
        cv.TieuDe,
        cv.MoTa,
        cv.Tag,
        cv.CoThoiGianCoDinh,
        cv.GioBatDauCoDinh,
        cv.GioKetThucCoDinh,
        cv.LapLai,
        cv.TrangThaiThucHien,
        cv.NgayTao,
        cv.ThoiGianUocTinh,
        cv.MucDoUuTien,
        cv.MucDoPhucTap,
        cv.MucDoTapTrung,
        cv.ThoiDiemThichHop,
        cv.LuongTheoGio,
        CASE cv.MucDoUuTien
          WHEN 1 THEN '#34D399'
          WHEN 2 THEN '#60A5FA'
          WHEN 3 THEN '#FBBF24'
          WHEN 4 THEN '#F87171'
          ELSE '#60A5FA'
        END AS MauSac
      FROM CongViec cv
      WHERE cv.MaCongViec = ? AND cv.UserID = ?`,
      [taskId, userId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy công việc",
      });
    }

    const task = rows[0];
    task.CoThoiGianCoDinh = !!task.CoThoiGianCoDinh;
    res.json({
      success: true,
      data: task,
    });
  } catch (error) {
    console.error("Lỗi lấy chi tiết công việc:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi server",
    });
  }
});

// PUT /api/tasks/:id
router.put("/:id", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const taskId = req.params.id;
    const d = req.body;

    const pool = await dbPoolPromise;
    const fields = [];
    const params = [];

    if (d.CoThoiGianCoDinh !== undefined) {
      fields.push("CoThoiGianCoDinh = ?");
      params.push(d.CoThoiGianCoDinh ? 1 : 0);

      if (d.GioBatDauCoDinh) {
        const start = new Date(d.GioBatDauCoDinh);
        if (isNaN(start.getTime())) {
          return res.status(400).json({ success: false, message: "Giờ bắt đầu không hợp lệ" });
        }
        fields.push("GioBatDauCoDinh = ?");
        params.push(start);

        if (!d.GioKetThucCoDinh && d.ThoiGianUocTinh) {
          const end = new Date(start.getTime() + (parseInt(d.ThoiGianUocTinh) || 60) * 60000);
          fields.push("GioKetThucCoDinh = ?");
          params.push(end);
        }
      }

      if (d.GioKetThucCoDinh) {
        const end = new Date(d.GioKetThucCoDinh);
        if (!isNaN(end.getTime())) {
          fields.push("GioKetThucCoDinh = ?");
          params.push(end);
        }
      }

      if (d.LapLai !== undefined) {
        fields.push("LapLai = ?");
        params.push(d.LapLai || null);
      }
    }

    if (d.TieuDe) { fields.push("TieuDe = ?"); params.push(d.TieuDe); }
    if (d.MoTa !== undefined) { fields.push("MoTa = ?"); params.push(d.MoTa); }
    if (d.MaLoai !== undefined) { fields.push("MaLoai = ?"); params.push(d.MaLoai); }
    if (d.Tag !== undefined) { fields.push("Tag = ?"); params.push(d.Tag); }
    if (d.ThoiGianUocTinh !== undefined) { fields.push("ThoiGianUocTinh = ?"); params.push(d.ThoiGianUocTinh); }
    if (d.MucDoUuTien !== undefined) { fields.push("MucDoUuTien = ?"); params.push(d.MucDoUuTien); }
    
    if (d.TrangThaiThucHien !== undefined) {
      let status = typeof d.TrangThaiThucHien === "string"
          ? STATUS_MAP[d.TrangThaiThucHien.toLowerCase()] ?? 0
          : d.TrangThaiThucHien;
      fields.push("TrangThaiThucHien = ?");
      params.push(status);
    }

    if (fields.length === 0) {
      return res.status(400).json({ success: false, message: "Không có dữ liệu để cập nhật" });
    }

    params.push(taskId, userId);
    const query = `UPDATE CongViec SET ${fields.join(", ")} WHERE MaCongViec = ? AND UserID = ?`;

    const [result] = await pool.execute(query, params);

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: "Không tìm thấy công việc" });
    }

    res.json({ success: true, message: "Cập nhật thành công" });
  } catch (error) {
    console.error("Lỗi cập nhật công việc:", error);
    res.status(500).json({ success: false, message: "Lỗi server" });
  }
});

// DELETE /api/tasks/:id
router.delete("/:id", authenticateToken, async (req, res) => {
  const userId = req.userId;
  const taskId = parseInt(req.params.id);

  if (isNaN(taskId)) {
    return res.status(400).json({ success: false, message: "ID không hợp lệ" });
  }

  const pool = require("../config/database").pool;
  const conn = await pool.getConnection();

  try {
    await conn.beginTransaction();

    const [taskCheck] = await conn.execute(
      "SELECT TieuDe FROM CongViec WHERE MaCongViec = ? AND UserID = ?",
      [taskId, userId]
    );

    if (taskCheck.length === 0) {
      await conn.rollback();
      conn.release();
      return res.status(404).json({
        success: false,
        message: "Không tìm thấy công việc hoặc không có quyền",
      });
    }
    const taskTitle = taskCheck[0].TieuDe;

    const [countRes] = await conn.execute(
      "SELECT COUNT(*) AS Count FROM LichTrinh WHERE MaCongViec = ?",
      [taskId]
    );
    const scheduleCount = countRes[0].Count;

    if (scheduleCount === 0) {
      await conn.execute(
        "DELETE FROM CongViec WHERE MaCongViec = ? AND UserID = ?",
        [taskId, userId]
      );
      await conn.commit();
      conn.release();
      return res.json({ success: true, message: "Xóa thành công" });
    }

    const force = req.query.force === "true" || req.body.force === true;
    if (!force) {
      await conn.rollback();
      conn.release();
      return res.status(200).json({
        success: false,
        requireConfirmation: true,
        message: `Công việc "${taskTitle}" có ${scheduleCount} lịch trình`,
        details: "Xóa công việc sẽ xóa luôn toàn bộ lịch trình liên quan",
        scheduleCount,
        taskTitle,
      });
    }

    await conn.execute("DELETE FROM LichTrinh WHERE MaCongViec = ?", [taskId]);
    await conn.execute("DELETE FROM CongViec WHERE MaCongViec = ? AND UserID = ?", [taskId, userId]);

    await conn.commit();
    conn.release();
    return res.json({
      success: true,
      message: `Đã xóa công việc và ${scheduleCount} lịch trình`,
      deletedSchedules: scheduleCount,
    });
  } catch (error) {
    await conn.rollback();
    conn.release();
    console.error("Lỗi xóa công việc:", error);
    res.status(500).json({
      success: false,
      message: "Lỗi server khi xóa công việc",
    });
  }
});

module.exports = router;
