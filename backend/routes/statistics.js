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

    const [totalRows] = await pool.execute(
      `SELECT
        COUNT(*) AS Total,
        SUM(CASE WHEN DaHoanThanh = 1 THEN 1 ELSE 0 END) AS Completed
      FROM LichTrinh
      WHERE UserID = ?
        AND GioBatDau >= ?
        AND GioBatDau <= ?`,
      [userId, startDate, endDate]
    );

    const total = totalRows[0].Total || 0;
    const completed = parseInt(totalRows[0].Completed) || 0;
    const pending = total - completed;
    const percent = total === 0 ? 0 : Math.round((completed / total) * 10000) / 100;

    const [dailyRows] = await pool.execute(
      `SELECT DATE(GioBatDau) AS Day,
        COUNT(*) AS Total,
        SUM(CASE WHEN DaHoanThanh = 1 THEN 1 ELSE 0 END) AS Completed
      FROM LichTrinh
      WHERE UserID = ?
        AND GioBatDau >= ?
        AND GioBatDau <= ?
      GROUP BY DATE(GioBatDau)
      ORDER BY Day ASC`,
      [userId, startDate, endDate]
    );

    const daily = dailyRows.map((r) => ({
      date: r.Day,
      total: r.Total,
      completed: parseInt(r.Completed) || 0,
    }));

    res.json({
      success: true,
      data: {
        total,
        completed,
        pending,
        percent,
        daily,
      },
    });
  } catch (error) {
    console.error("Lỗi statistics:", error);
    res.status(500).json({ success: false, message: "Lỗi server" });
  }
});

module.exports = router;
