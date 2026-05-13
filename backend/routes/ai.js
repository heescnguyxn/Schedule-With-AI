const express = require("express");
const router = express.Router();
const { authenticateToken } = require("../middleware/auth");
const { dbPoolPromise } = require("../config/database");
require("dotenv").config();

// GEMINI AI INITIALIZATION
let geminiModel = null;
let geminiAvailable = false;

try {
  const { GoogleGenerativeAI } = require("@google/generative-ai");

  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim() !== "") {
    console.log("Initializing Gemini AI...");

    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

    geminiModel = genAI.getGenerativeModel({
      model: "gemini-2.5-flash",
      generationConfig: {
        temperature: 0.7,
        topP: 0.8,
        topK: 40,
        maxOutputTokens: 2048,
      },
    });

    geminiAvailable = true;
    console.log(
      "Gemini AI initialized successfully with model: gemini-2.5-flash"
    );
  } else {
    console.warn("GEMINI_API_KEY is missing or empty in .env file");
    console.log("AI will run in simulation mode");
  }
} catch (error) {
  console.error("Error initializing Gemini AI:", error.message);
  console.log("AI will run in simulation mode");
}

// HELPER FUNCTIONS

async function getTaskDetailsFromDatabase(taskIds, userId) {
  try {
    if (!taskIds || taskIds.length === 0) {
      return [];
    }

    const pool = await dbPoolPromise;
    const placeholders = taskIds.map(() => "?").join(",");

    const query = `
      SELECT 
        cv.MaCongViec as id,
        cv.TieuDe as title,
        cv.ThoiGianUocTinh as estimatedMinutes,
        cv.MucDoUuTien as priority,
        cv.MucDoPhucTap as complexity,
        cv.MucDoTapTrung as focusLevel,
        cv.ThoiDiemThichHop as suitableTimeCode,
        '' as color
      FROM CongViec cv
      WHERE cv.MaCongViec IN (${placeholders}) 
        AND cv.UserID = ?
        AND cv.TrangThaiThucHien = 0
    `;

    const [rows] = await pool.execute(query, [...taskIds, userId]);

    const taskDetails = rows.map((task) => {
      const timeMap = {
        1: "morning",
        2: "noon",
        3: "afternoon",
        4: "evening",
        5: "anytime",
      };

      const getColorByPriority = (priority) => {
        switch (priority) {
          case 1: return "#10B981";
          case 2: return "#3B82F6";
          case 3: return "#F59E0B";
          case 4: return "#EF4444";
          default: return "#8B5CF6";
        }
      };

      return {
        id: task.id,
        title: task.title,
        estimatedMinutes: task.estimatedMinutes || 60,
        priority: task.priority || 2,
        complexity: task.complexity || 2,
        focusLevel: task.focusLevel || 2,
        suitableTime: timeMap[task.suitableTimeCode] || "anytime",
        color: getColorByPriority(task.priority || 2),
      };
    });

    console.log(`Loaded ${taskDetails.length} task details from database`);
    return taskDetails;
  } catch (error) {
    console.error("Error fetching task details:", error);
    return [];
  }
}

async function getExistingEvents(userId, startDate, endDate) {
  try {
    const pool = await dbPoolPromise;

    const query = `
      SELECT 
        lt.GioBatDau as start_time,
        lt.GioKetThuc as end_time,
        cv.TieuDe as title
      FROM LichTrinh lt
      INNER JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE cv.UserID = ?
        AND lt.GioBatDau >= ?
        AND lt.GioBatDau <= ?
      ORDER BY lt.GioBatDau
    `;

    const [rows] = await pool.execute(query, [userId, new Date(startDate), new Date(endDate)]);

    console.log(`Found ${rows.length} existing events`);
    return rows.map((event) => ({
      ...event,
      start: event.start_time,
      end: event.end_time,
    }));
  } catch (error) {
    console.error("Error fetching existing events:", error.message);
    return [];
  }
}

function buildGeminiPrompt(
  taskDetails,
  startDate,
  endDate,
  options,
  existingEvents,
  additionalInstructions = ""
) {
  const taskList = taskDetails
    .map(
      (task) => `
    - Công việc "${task.title}" (ID: ${task.id}):
      + Thời lượng: ${task.estimatedMinutes} phút
      + Ưu tiên: ${task.priority}/4
      + Thời điểm thích hợp: ${task.suitableTime}
      + Độ phức tạp: ${task.complexity}/5
      + Màu: ${task.color}
  `
    )
    .join("\n");

  const existingSchedule = existingEvents
    .map(
      (event) => `
    - "${event.title}": ${new Date(event.start).toLocaleString("vi-VN")}
  `
    )
    .join("\n");

  const additionalInstructionsText = additionalInstructions.trim()
    ? `\nHƯỚNG DẪN THÊM CỦA NGƯỜI DÙNG: ${additionalInstructions}\n`
    : "";

  return `Bạn là trợ lý lập lịch thông minh. Hãy sắp xếp các công việc sau vào lịch:

CÁC CÔNG VIỆC CẦN SẮP XẾP:
${taskList}

KHOẢNG THỜI GIAN: Từ ${startDate} đến ${endDate}

LỊCH HIỆN CÓ (tránh trùng):
${existingEvents.length > 0 ? existingSchedule : "Không có lịch"}

YÊU CẦU:
1. ${options.considerPriority ? "Ưu tiên việc quan trọng trước" : "Bình thường"}
2. ${options.avoidConflict ? "Tránh trùng lịch có sẵn" : "Không cần tránh"}
3. ${options.balanceWorkload ? "Cân bằng công việc các ngày" : "Không cần cân bằng"}
4. Xếp việc vào thời điểm thích hợp của nó (morning/noon/afternoon/evening)
5. Mỗi ngày không quá 8 tiếng làm việc
6. Làm việc từ 8:00 đến 22:00${additionalInstructionsText}

Hãy trả về KẾT QUẢ dưới dạng JSON (CHỈ TRẢ VỀ JSON, KHÔNG GIẢI THÍCH):

{
  "suggestions": [
    {
      "taskId": [số],
      "scheduledTime": "YYYY-MM-DDTHH:mm:ss",
      "durationMinutes": [số],
      "reason": "lý do bằng tiếng Việt"
    }
  ],
  "summary": "tóm tắt bằng tiếng Việt",
  "statistics": {
    "totalTasks": [số],
    "totalHours": [số],
    "daysUsed": [số]
  }
}

Ví dụ scheduledTime: "2025-12-04T09:00:00"
Thời gian phải nằm trong khoảng từ ${startDate} đến ${endDate}.`;
}

async function callGeminiAI(prompt) {
  try {
    console.log("Calling Gemini AI API...");

    if (!geminiAvailable || !geminiModel) {
      throw new Error("Gemini AI is not available");
    }

    const maxRetries = 2;
    let lastError = null;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`Attempt ${attempt}/${maxRetries}`);

        const result = await geminiModel.generateContent(prompt);
        const response = await result.response;
        const text = response.text();

        console.log("Gemini AI response received");

        const jsonMatch = text.match(/{[\s\S]*}/);
        if (!jsonMatch) {
          throw new Error("No JSON found in response");
        }

        const jsonStr = jsonMatch[0];
        const parsed = JSON.parse(jsonStr);

        if (!parsed.suggestions || !Array.isArray(parsed.suggestions)) {
          throw new Error("Invalid response format: missing suggestions array");
        }

        console.log(`Parsed ${parsed.suggestions.length} suggestions`);
        return parsed;
      } catch (attemptError) {
        lastError = attemptError;
        console.log(`Attempt ${attempt} failed:`, attemptError.message);

        if (attempt < maxRetries) {
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
    }

    throw lastError;
  } catch (error) {
    console.error("Gemini AI API error:", error.message);
    throw error;
  }
}

async function generateSimulatedSchedule(
  taskDetails,
  startDate,
  endDate,
  options,
  existingEvents
) {
  console.log("Generating simulated schedule...");

  const suggestions = [];
  const start = new Date(startDate);
  const end = new Date(endDate);

  const daysDiff = Math.ceil((end - start) / (1000 * 60 * 60 * 24));
  const days = Math.max(1, Math.min(daysDiff, 7));

  const sortedTasks = [...taskDetails].sort((a, b) => b.priority - a.priority);

  const dailySlots = [
    { hour: 9, label: "sáng" },
    { hour: 13, label: "chiều" },
    { hour: 16, label: "chiều muộn" },
    { hour: 19, label: "tối" },
  ];

  for (let i = 0; i < sortedTasks.length; i++) {
    const task = sortedTasks[i];

    const dayIndex = i % days;
    const scheduleDate = new Date(start);
    scheduleDate.setDate(scheduleDate.getDate() + dayIndex);

    let slotIndex = 0;
    switch (task.suitableTime) {
      case "morning": slotIndex = 0; break;
      case "noon": slotIndex = 1; break;
      case "afternoon": slotIndex = 2; break;
      case "evening": slotIndex = 3; break;
      default: slotIndex = i % dailySlots.length;
    }

    const slot = dailySlots[slotIndex];
    scheduleDate.setHours(slot.hour, 0, 0, 0);

    let hasConflict = false;
    if (options.avoidConflict && existingEvents.length > 0) {
      const taskEnd = new Date(
        scheduleDate.getTime() + task.estimatedMinutes * 60000
      );
      hasConflict = existingEvents.some((event) => {
        const eventStart = new Date(event.start);
        const eventEnd = new Date(event.end);
        return scheduleDate < eventEnd && taskEnd > eventStart;
      });

      if (hasConflict) {
        slotIndex = (slotIndex + 1) % dailySlots.length;
        scheduleDate.setHours(dailySlots[slotIndex].hour);
      }
    }

    const reasons = [
      `Ưu tiên ${task.priority}, xếp vào buổi ${slot.label}`,
      `Phù hợp với thời điểm ${task.suitableTime}`,
      `Công việc quan trọng, cần hoàn thành sớm`,
      `Phân bố hợp lý trong kế hoạch tuần`,
    ];

    const reason = reasons[Math.floor(Math.random() * reasons.length)];

    suggestions.push({
      taskId: task.id,
      scheduledTime: scheduleDate.toISOString(),
      durationMinutes: task.estimatedMinutes,
      reason: reason,
      color: task.color,
    });
  }

  const uniqueDays = new Set(
    suggestions.map((s) => new Date(s.scheduledTime).toDateString())
  ).size;

  const totalMinutes = suggestions.reduce(
    (sum, s) => sum + s.durationMinutes,
    0
  );

  return {
    suggestions,
    summary: `Đã tạo ${
      suggestions.length
    } khung giờ trong ${uniqueDays} ngày. Tổng thời lượng: ${Math.round(
      totalMinutes / 60
    )} giờ.`,
    statistics: {
      totalTasks: suggestions.length,
      totalHours: Math.round(totalMinutes / 60),
      daysUsed: uniqueDays,
    },
  };
}

router.post("/suggest-schedule", authenticateToken, async (req, res) => {
  console.log("\n" + "=".repeat(50));
  console.log("AI SCHEDULE REQUEST RECEIVED");
  console.log("=".repeat(50));

  try {
    const userId = req.userId;
    const { tasks: taskIds, startDate, endDate, options = {} } = req.body;
    const additionalInstructions = req.body.additionalInstructions || "";

    console.log("Additional instructions:", additionalInstructions);

    if (!taskIds || !Array.isArray(taskIds) || taskIds.length === 0) {
      return res.status(400).json({ success: false, message: "Vui lòng chọn ít nhất một công việc" });
    }

    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: "Vui lòng chọn khoảng thời gian" });
    }

    const taskDetails = await getTaskDetailsFromDatabase(taskIds, userId);
    if (taskDetails.length === 0) {
      return res.status(404).json({ success: false, message: "Không tìm thấy công việc được chọn" });
    }

    let existingEvents = [];
    if (options.avoidConflict) {
      try {
        existingEvents = await getExistingEvents(userId, startDate, endDate);
      } catch (eventError) {
        existingEvents = [];
      }
    }

    let aiResult;
    let mode = "simulation";

    if (geminiAvailable) {
      try {
        const prompt = buildGeminiPrompt(
          taskDetails,
          startDate,
          endDate,
          options,
          existingEvents,
          additionalInstructions
        );

        aiResult = await callGeminiAI(prompt);
        mode = "gemini";
      } catch (aiError) {
        aiResult = await generateSimulatedSchedule(
          taskDetails,
          startDate,
          endDate,
          options,
          existingEvents
        );
        mode = "simulation_fallback";
      }
    } else {
      aiResult = await generateSimulatedScheduleWithInstructions(
        taskDetails,
        startDate,
        endDate,
        options,
        existingEvents,
        additionalInstructions
      );
      mode = "simulation";
    }

    if (!aiResult.suggestions || !Array.isArray(aiResult.suggestions)) {
      throw new Error("Invalid response format from AI");
    }

    const response = {
      success: true,
      data: {
        suggestions: aiResult.suggestions.map((suggestion) => ({
          taskId: suggestion.taskId,
          scheduledTime: suggestion.scheduledTime,
          durationMinutes: suggestion.durationMinutes,
          reason: suggestion.reason || "Được xếp tự động",
          color: suggestion.color || "#8B5CF6",
        })),
        summary: aiResult.summary || `Đã tạo ${aiResult.suggestions.length} khung giờ`,
        statistics: aiResult.statistics || {
          totalTasks: aiResult.suggestions.length,
          totalHours: Math.round(
            aiResult.suggestions.reduce((sum, s) => sum + s.durationMinutes, 0) / 60
          ),
          daysUsed: Math.min(
            new Set(aiResult.suggestions.map((s) => new Date(s.scheduledTime).toDateString())).size,
            7
          ),
        },
        mode: mode,
      },
      message: mode === "gemini" ? "AI đã tạo lịch trình thành công" : "Đã tạo lịch trình (chế độ mô phỏng)",
    };

    res.json(response);
  } catch (error) {
    console.error("AI processing failed:", error);
    res.status(500).json({ success: false, message: "Lỗi xử lý AI", mode: "error" });
  }
});

async function generateSimulatedScheduleWithInstructions(
  taskDetails,
  startDate,
  endDate,
  options,
  existingEvents,
  additionalInstructions = ""
) {
  const baseSchedule = await generateSimulatedSchedule(
    taskDetails,
    startDate,
    endDate,
    options,
    existingEvents
  );

  if (additionalInstructions.trim()) {
    baseSchedule.suggestions = baseSchedule.suggestions.map((suggestion) => ({
      ...suggestion,
      reason: suggestion.reason + " (Có hướng dẫn bổ sung từ người dùng)",
    }));
    baseSchedule.summary = `Đã tạo ${baseSchedule.suggestions.length} khung giờ với hướng dẫn bổ sung`;
  }

  return baseSchedule;
}

router.post("/save-ai-suggestions", authenticateToken, async (req, res) => {
  const { suggestions } = req.body;
  const userId = req.userId;

  if (!suggestions || !Array.isArray(suggestions) || suggestions.length === 0) {
    return res.status(400).json({ success: false, message: "Danh sách rỗng" });
  }

  try {
    const pool = await dbPoolPromise;

    await pool.execute(
      `DELETE FROM LichTrinh WHERE UserID = ? AND AI_DeXuat = 1`,
      [userId]
    );

    const savedIds = [];
    for (const s of suggestions) {
      const start = new Date(s.scheduledTime);
      const end = new Date(start.getTime() + s.durationMinutes * 60000);

      const [result] = await pool.execute(
        `INSERT INTO LichTrinh 
          (MaCongViec, GioBatDau, GioKetThuc, GhiChu, AI_DeXuat, UserID)
        VALUES 
          (?, ?, ?, ?, 1, ?)`,
        [s.taskId, start, end, s.reason || "AI đề xuất", userId]
      );

      if (result.insertId) {
        savedIds.push(result.insertId);
      }
    }

    res.json({ success: true, saved: savedIds.length, savedIds: savedIds });
  } catch (err) {
    console.error("❌ Lỗi lưu AI suggestions:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

router.get("/test", authenticateToken, (req, res) => {
  res.json({
    success: true,
    geminiAvailable: geminiAvailable,
    model: "gemini-2.5-flash",
    message: geminiAvailable ? "Gemini AI is ready to use" : "Gemini AI is not available",
    timestamp: new Date().toISOString(),
  });
});

router.delete("/clear-old-suggestions", authenticateToken, async (req, res) => {
  try {
    const userId = req.userId;
    const pool = await dbPoolPromise;

    const [countResult] = await pool.execute(
      `SELECT COUNT(*) as count FROM LichTrinh WHERE UserID = ? AND AI_DeXuat = 1`,
      [userId]
    );

    const oldCount = countResult[0]?.count || 0;

    await pool.execute(
      `DELETE FROM LichTrinh WHERE UserID = ? AND AI_DeXuat = 1`,
      [userId]
    );

    res.json({ success: true, clearedCount: oldCount, message: `Đã xóa ${oldCount} lịch trình AI cũ` });
  } catch (error) {
    console.error("❌ Error clearing old AI suggestions:", error);
    res.status(500).json({ success: false, message: "Lỗi khi xóa lịch trình AI cũ", error: error.message });
  }
});

router.get("/events/ai", authenticateToken, async (req, res) => {
  const userId = req.userId;

  try {
    const pool = await dbPoolPromise;
    const [rows] = await pool.execute(
      `SELECT 
        lt.MaLichTrinh,
        lt.MaCongViec,
        lt.GioBatDau,
        lt.GioKetThuc,
        lt.GhiChu,
        cv.TieuDe,
        cv.MucDoUuTien
      FROM LichTrinh lt
      INNER JOIN CongViec cv ON lt.MaCongViec = cv.MaCongViec
      WHERE cv.UserID = ? 
        AND lt.AI_DeXuat = 1
        AND lt.GioBatDau >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      ORDER BY lt.GioBatDau DESC`,
      [userId]
    );

    const events = rows.map((ev) => ({
      MaLichTrinh: ev.MaLichTrinh,
      MaCongViec: ev.MaCongViec,
      TieuDe: ev.TieuDe,
      GioBatDau: ev.GioBatDau,
      GioKetThuc: ev.GioKetThuc,
      GhiChu: ev.GhiChu || "AI đề xuất",
      Color: "#8B5CF6",
      priority: ev.MucDoUuTien,
    }));

    res.json({ success: true, data: events });
  } catch (err) {
    console.error("Lỗi lấy lịch AI:", err);
    res.status(500).json({ success: false, message: err.message });
  }
});

module.exports = router;
