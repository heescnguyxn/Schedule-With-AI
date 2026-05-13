require("dotenv").config();
const express = require("express");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");

const { dbPoolPromise } = require("../config/database");
const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRES_IN = "7d";

router.post("/register", async (req, res) => {
  try {
    const { username, email, password, hoten } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({
        success: false,
        message: "Vui lòng nhập đầy đủ thông tin",
      });
    }

    const pool = await dbPoolPromise;

    // Kiểm tra trùng
    const [check] = await pool.execute(
      "SELECT UserID FROM Users WHERE Username = ? OR Email = ?",
      [username, email]
    );

    if (check.length > 0) {
      return res.status(400).json({
        success: false,
        message: "Tên đăng nhập hoặc email đã tồn tại",
      });
    }

    // Tạo user
    const hashed = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      `INSERT INTO Users (Username, Password, Email, HOTen, CreatedDate, NgayTao, LuongTheoGio, IsActive)
       VALUES (?, ?, ?, ?, NOW(), NOW(), 29000, 1)`,
      [username, hashed, email, hoten || username]
    );

    const newUserId = result.insertId;

    // Lấy thông tin user vừa tạo
    const [userRows] = await pool.execute(
      "SELECT * FROM Users WHERE UserID = ?",
      [newUserId]
    );
    const newUser = userRows[0];

    // Tạo 4 danh mục mặc định
    const defaultCats = [
      { TenLoai: "Công việc", MoTa: "Công việc hàng ngày" },
      { TenLoai: "Cá nhân", MoTa: "Việc cá nhân" },
      { TenLoai: "Học tập", MoTa: "Học tập và phát triển" },
      { TenLoai: "Sức khỏe", MoTa: "Chăm sóc sức khỏe" },
    ];

    for (const c of defaultCats) {
      await pool.execute(
        `INSERT INTO LoaiCongViec (UserID, TenLoai, MoTa) VALUES (?, ?, ?)`,
        [newUserId, c.TenLoai, c.MoTa]
      );
    }

    const token = jwt.sign(
      {
        userId: newUser.UserID,
        username: newUser.Username,
      },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    return res.status(201).json({
      success: true,
      message: "Đăng ký thành công",
      data: {
        token: token,
        user: {
          id: newUser.UserID,
          username: newUser.Username,
          email: newUser.Email,
          hoten: newUser.HOTen || newUser.Username,
        },
      },
    });
  } catch (err) {
    console.error("Lỗi đăng ký:", err);
    return res.status(500).json({
      success: false,
      message: "Lỗi server: " + err.message,
    });
  }
});

router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      "SELECT * FROM Users WHERE Username = ? OR Email = ?",
      [username, username]
    );

    const user = rows[0];

    if (!user || !(await bcrypt.compare(password, user.Password))) {
      return res.status(401).json({
        success: false,
        message: "Tên đăng nhập hoặc mật khẩu không đúng",
      });
    }

    // Cập nhật LastLogin
    await pool.execute(
      "UPDATE Users SET LastLogin = NOW() WHERE UserID = ?",
      [user.UserID]
    );

    // Tạo token
    const token = jwt.sign(
      { userId: user.UserID, username: user.Username },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN }
    );

    res.json({
      success: true,
      message: "Đăng nhập thành công",
      data: {
        token,
        user: {
          id: user.UserID,
          username: user.Username,
          email: user.Email,
          hoten: user.HOTen,
          luongTheoGio: user.LuongTheoGio || 0,
        },
      },
    });
  } catch (error) {
    console.error("Lỗi đăng nhập:", error);
    res
      .status(500)
      .json({ success: false, message: "Lỗi server khi đăng nhập" });
  }
});

router.get("/verify", async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    return res.status(401).json({ success: false, message: "Không có token" });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const pool = await dbPoolPromise;

    const [rows] = await pool.execute(
      "SELECT UserID, Username, Email, HOTen, LuongTheoGio FROM Users WHERE UserID = ?",
      [decoded.userId]
    );

    if (rows.length === 0) {
      throw new Error("User not found");
    }

    res.json({
      success: true,
      data: { user: rows[0] },
    });
  } catch (error) {
    res
      .status(401)
      .json({ success: false, message: "Token không hợp lệ hoặc đã hết hạn" });
  }
});

router.post("/logout", (req, res) => {
  res.json({ success: true, message: "Đăng xuất thành công" });
});

module.exports = router;
