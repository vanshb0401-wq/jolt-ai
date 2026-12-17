
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import OpenAI from "openai";
import pdfParse from "pdf-parse";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const publicDir = path.join(root, "public");
const dataDir = path.join(root, "data");
const uploadDir = path.join(root, "uploads");
const bookPath = path.join(dataDir, "textbook.json");

const app = express();

// CORS
const allowedOrigins = [
  "https://luxury-gumption-92086c.netlify.app"
];

app.use((req, res, next) => {
  const origin = req.headers.origin;

  const isAllowed =
    allowedOrigins.includes(origin) ||
    /^https:\/\/[a-z0-9-]+--luxury-gumption-92086c\.netlify\.app$/i.test(origin || "");

  if (isAllowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  }

  if (req.method === "OPTIONS") {
    return res.sendStatus(isAllowed ? 204 : 403);
  }

  next();
});

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(express.static(publicDir));

app.use("/api/", rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false
}));

// Temporary disk-based upload storage
const upload = multer({
  storage: multer.diskStorage({
    destination: async (_req, _file, cb) => {
      try {
        await fs.mkdir(uploadDir, { recursive: true });
        cb(null, uploadDir);
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, file, cb) => {
      const safeName =
        `${Date.now()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      cb(null, safeName);
    }
  }),
  limits: {
    fileSize: 350 * 1024 * 1024,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.mimetype === "application/pdf" ||
      file.mimetype.startsWith("image/");

    cb(ok ? null : new Error("Upload a PDF or an image."), ok);
  }
});

async function removeUploadedFile(file) {
  if (file?.path) {
    await fs.unlink(file.path).catch(() => {});
  }
}

const groq = () => {
  if (!process.env.GROQ_API_KEY) {
    throw new Error("The server is missing GROQ_API_KEY. Add it to Railway Variables.");
  }

  return new OpenAI({
    apiKey: process.env.GROQ_API_KEY,
    baseURL: "https://api.groq.com/openai/v1"
  });
};

async function getBook() {
  try {
    return JSON.parse(await fs.readFile(bookPath, "utf8"));
  } catch {
    return { title: "", pages: 0, chunks: [] };
  }
}

function splitIntoChunks(text, size = 1400, overlap = 180) {
  const clean = text.replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const chunks = [];

  for (let start = 0; start < clean.length; start += size - overlap) {
    const part = clean.slice(start, start + size).trim();

    if (part.length > 80) {
      chunks.push({
        text: part,
        index: chunks.length + 1
      });
    }
  }

  return chunks;
}

function terms(s) {
  return (s.toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(x => x.length > 2);
}

function retrieve(chunks, question, count = 5) {
  const q = new Set(terms(question));

  return chunks.map(c => {
    const words = terms(c.text);
    let score = 0;

    for (const w of words) {
      if (q.has(w)) score++;
    }

    return { ...c, score };
  })
  .filter(c => c.score > 0)
  .sort((a, b) => b.score - a.score)
  .slice(0, count);
}

// Health check
app.get("/api/health", async (_req, res) => {
  const book = await getBook();

  res.json({
    ok: true,
    service: "Jolt",
    textbookLoaded: book.chunks.length > 0,
    textbookChunks: book.chunks.length,
    uploadLimitMB: 350
  });
});

// Textbook upload and indexing
app.post("/api/textbook", upload.single("file"), async (req, res) => {
  try {
    if (!req.file || req.file.mimetype !== "application/pdf") {
      return res.status(400).json({
        error: "Choose a PDF textbook."
      });
    }

    const buffer = await fs.readFile(req.file.path);
    const parsed = await pdfParse(buffer);
    const chunks = splitIntoChunks(parsed.text || "");

    if (!chunks.length) {
      return res.status(422).json({
        error: "No selectable text was found. This PDF may need OCR."
      });
    }

    await fs.mkdir(dataDir, { recursive: true });

    const record = {
      title: req.file.originalname,
      pages: parsed.numpages || 0,
      chunks,
      importedAt: new Date().toISOString()
    };

    await fs.writeFile(
      bookPath,
      JSON.stringify(record),
      "utf8"
    );

    res.json({
      ok: true,
      title: record.title,
      pages: record.pages,
      chunks: chunks.length
    });

  } catch (err) {
    console.error("Textbook import:", err);

    res.status(500).json({
      error: err.message || "Textbook import failed."
    });

  } finally {
    await removeUploadedFile(req.file);
  }
});

// AI chat
app.post("/api/chat", upload.single("file"), async (req, res) => {
  try {
    const message = String(req.body.message || "").trim();

    if (!message && !req.file) {
      return res.status(400).json({
        error: "Type a question or attach an image."
      });
    }

    const history = (() => {
      try {
        return JSON.parse(req.body.history || "[]");
      } catch {
        return [];
      }
    })();

    const selectedChapter = String(req.body.chapter || "");
    const book = await getBook();

    const matches = retrieve(
      book.chunks,
      `${selectedChapter} ${message}`,
      5
    );

    const textbookContext = matches.length
      ? matches.map((m, i) =>
          `[Textbook extract ${i + 1}]\n${m.text}`
        ).join("\n\n")
      : "No matching passage was found in the uploaded textbook. Do not claim the answer comes from the textbook.";

    const instructions = `You are Jolt, a patient and encouraging mathematics tutor for students studying STP Mathematics 9, Third Edition.

${selectedChapter
  ? `The student's selected chapter is: ${selectedChapter}.`
  : "No chapter is selected. Identify the maths topic from the student's question and teach it directly. Never force the student to select a chapter before answering."}

You can answer even when no chapter is selected. If a chapter is selected, use it as helpful context but still answer the actual question.

Teach in clear numbered steps using language suitable for a Year 9 student. State the formula before substituting values, show calculations, explain why each step is taken, and clearly mark the final answer. Check arithmetic.

Use uploaded textbook extracts when relevant and preserve their terminology. If the extracts do not contain the requested fact or exercise, be honest: say that the exact textbook answer is not available in the uploaded extracts and ask for the relevant page or photo rather than inventing textbook wording, page numbers, or answers.

You may still explain the general maths method, clearly distinguishing it from textbook-derived content.

Uploaded textbook extracts:
${textbookContext}`;

    const messages = [
      { role: "system", content: instructions }
    ];

    for (const item of Array.isArray(history) ? history.slice(-8) : []) {
      if (
        item &&
        ["user", "assistant"].includes(item.role) &&
        typeof item.content === "string"
      ) {
        messages.push({
          role: item.role,
          content: item.content.slice(0, 4000)
        });
      }
    }

    const userContent = [];

    if (message) {
      userContent.push({
        type: "text",
        text: message
      });
    }

    if (req.file && req.file.mimetype.startsWith("image/")) {
      const imageBuffer = await fs.readFile(req.file.path);
      const dataUrl =
        `data:${req.file.mimetype};base64,${imageBuffer.toString("base64")}`;

      userContent.push({
        type: "image_url",
        image_url: { url: dataUrl }
      });

    } else if (req.file) {
      userContent.push({
        type: "text",
        text: `Student attached ${req.file.originalname}. Upload textbook PDFs using the textbook button.`
      });
    }

    messages.push({
      role: "user",
      content: userContent.length === 1 && userContent[0].type === "text"
        ? userContent[0].text
        : userContent
    });

    const response = await groq().chat.completions.create({
      model: process.env.GROQ_MODEL || "qwen/qwen3.8-27b",
      messages,
      max_completion_tokens: Number(
        process.env.JOLT_MAX_COMPLETION_TOKENS || 4000
      )
    });

    res.json({
      reply: response.choices?.[0]?.message?.content ||
        "I couldn't form an answer. Please try again."
    });

  } catch (err) {
    console.error("Jolt chat:", err);

    const status =
      err.status && err.status >= 400 && err.status < 600
        ? err.status
        : 500;

    res.status(status).json({
      error: err.message || "Jolt couldn't answer just now."
    });

  } finally {
    await removeUploadedFile(req.file);
  }
});

// Upload and processing errors
app.use((err, _req, res, _next) => {
  console.error(err);

  res.status(
    err.code === "LIMIT_FILE_SIZE" ? 413 : 400
  ).json({
    error: err.code === "LIMIT_FILE_SIZE"
      ? "File is too large. Maximum upload size is 350 MB."
      : err.message || "Upload failed."
  });
});

const port = Number(process.env.PORT || 3000);

app.listen(port, () => {
  console.log(`Jolt is running on port ${port}`);
});
