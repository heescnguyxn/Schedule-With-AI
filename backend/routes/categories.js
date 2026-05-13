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
    return res.status(403).json({ success: false, message: "Token không hợp lệ" });
  }
};

router.use(authenticateToken);

router.get("/", async (req, res) => {
  try {
    const pool = await dbPoolPromise;
    const [rows] = await pool.execute(
      `SELECT MaLoai, TenLoai, MoTa FROM LoaiCongViec WHERE UserID = ?`,
      [req.userId]
    );

    res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Lỗi tải danh mục:", error);
    res.status(500).json({ success: false, message: "Lỗi tải danh mục" });
  }
});

router.post("/", async (req, res) => {
  try {
    const { TenLoai, MoTa } = req.body;

    if (!TenLoai) {
      return res.status(400).json({ success: false, message: "Thiếu tên danh mục" });
    }

    const pool = await dbPoolPromise;
    const [result] = await pool.execute(
      `INSERT INTO LoaiCongViec (UserID, TenLoai, MoTa) VALUES (?, ?, ?)`,
      [req.userId, TenLoai, MoTa || ""]
    );

    const [rows] = await pool.execute(
      `SELECT MaLoai, TenLoai, MoTa FROM LoaiCongViec WHERE MaLoai = ?`,
      [result.insertId]
    );

    res.json({ success: true, data: rows[0] });
  } catch (error) {
    console.error("Lỗi tạo danh mục:", error);
    res.status(500).json({ success: false, message: "Lỗi tạo danh mục" });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { TenLoai, MoTa } = req.body;
    const pool = await dbPoolPromise;

    await pool.execute(
      `UPDATE LoaiCongViec SET TenLoai = ?, MoTa = ? WHERE MaLoai = ? AND UserID = ?`,
      [TenLoai, MoTa || "", req.params.id, req.userId]
    );

    res.json({ success: true, message: "Cập nhật thành công" });
  } catch (error) {
    console.error("Lỗi cập nhật danh mục:", error);
    res.status(500).json({ success: false, message: "Lỗi cập nhật danh mục" });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const pool = await dbPoolPromise;
    await pool.execute(
      `DELETE FROM LoaiCongViec WHERE MaLoai = ? AND UserID = ?`,
      [req.params.id, req.userId]
    );

    res.json({ success: true, message: "Xóa danh mục thành công" });
  } catch (error) {
    console.error("Lỗi xóa danh mục:", error);
    res.status(500).json({ success: false, message: "Lỗi xóa danh mục" });
  }
});

module.exports = router;
