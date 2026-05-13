const express = require("express");
const router = express.Router();
const { dbPoolPromise } = require("../config/database");
const { authenticateToken } = require("../middleware/auth");

router.use(authenticateToken);

router.get("/", async (req, res) => {
  try {
    const userId = req.userId;
    const { from, to } = req.query;
    const endDate = to ? new Date(to) : new Date();
    const startDate = from ? new Date(from) : new Date(endDate.getTime() - 30 * 24 * 3600 * 1000);

    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      `SELECT
        lt.MaLichTrinh,
        lt.TieuDe AS LichTieuDe,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.GhiChu,
        lt.DaHoanThanh,
        cv.MaCongViec,
        cv.TieuDe AS CongViecTieuDe,
        cv.LuongTheoGio,
        cv.ThoiGianUocTinh
      FROM LichTrinh lt
      LEFT JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE lt.UserID = ?
        AND lt.DaHoanThanh = 1
        AND lt.GioKetThuc >= ?
        AND lt.GioKetThuc <= ?
      ORDER BY lt.GioKetThuc DESC`,
      [userId, startDate, endDate]
    );

    const entries = rows.map((r) => {
      let hours = 0;
      if (r.GioBatDau && r.GioKetThuc) {
        const start = new Date(r.GioBatDau);
        const end = new Date(r.GioKetThuc);
        hours = Math.round(((end - start) / (1000 * 60)) / 60 * 100) / 100;
      } else if (r.ThoiGianUocTinh) {
        hours = Math.round((r.ThoiGianUocTinh / 60) * 100) / 100;
      }

      const rate = r.LuongTheoGio ? parseFloat(r.LuongTheoGio) : 0;
      const amount = Math.round(hours * rate * 100) / 100;

      return {
        id: r.MaLichTrinh,
        title: r.CongViecTieuDe || r.LichTieuDe || "(Không có tiêu đề)",
        date: r.GioKetThuc || r.GioBatDau,
        rate,
        hours,
        note: r.GhiChu || "",
        amount,
      };
    });

    const totalAmount = entries.reduce((s, e) => s + (e.amount || 0), 0);

    res.json({ success: true, data: { entries, totalAmount } });
  } catch (error) {
    console.error("Lỗi salary:", error);
    res.status(500).json({ success: false, message: "Lỗi server" });
  }
});

module.exports = router;
