require("dotenv").config();
const mysql = require("mysql2/promise");

const pool = mysql.createPool({
  host: process.env.DB_SERVER || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_DATABASE || "LoginDB",
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Kiểm tra kết nối
const dbPoolPromise = pool.getConnection()
  .then((conn) => {
    console.log("✅ Connected to MySQL Server");
    conn.release();
    return pool; // Trả về pool để dùng chung
  })
  .catch((err) => {
    console.error("❌ Database connection failed:", err);
    process.exit(1);
  });

module.exports = {
  dbPoolPromise,
  pool
};
