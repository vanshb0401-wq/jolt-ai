import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod/v4";
import OpenAI from "openai";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const bookPath = path.join(root, "data", "textbook.json");

async function getBook() {
  try {
    return JSON.parse(await fs.readFile(bookPath, "utf8"));
  } catch {
    return { title: "", pages: 0, chunks: [] };
  }
}

function terms(value) {
  return (String(value).toLowerCase().match(/[a-z0-9]+/g) || [])
    .filter(term => term.length > 2);
}

function retrieve(chunks, query, count = 5) {
  const queryTerms = new Set(terms(query));
  return chunks
    .map(chunk => {
      const words = terms(chunk.text || "");
      let score = 0;
      for (const word of words) if (queryTerms.has(word)) score++;
      return { ...chunk, score };
    })
    .filter(chunk => chunk.score > 0)
    .sort((a, b) => b.score - a.score || (a.index || 0) - (b.index || 0))
    .slice(0, count);
}

function textResult(value) {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

function groq() {
  if (!process.env.GROQ_API_KEY) throw new Error("Jolt is missing GROQ_API_KEY in its server environment.");
  return new OpenAI({
    apiKey: process.env.GROQ_API_KEY,
    baseURL: "https://api.groq.com/openai/v1"
  });
}

async function answerWithJolt(question, mode = "tutor") {
  const book = await getBook();
  const matches = retrieve(book.chunks || [], question, 5);
  const excerpts = matches.length
    ? matches.map(item => `[Document extract ${item.index}]\n${item.text}`).join("\n\n")
    : "No relevant extract was found in the uploaded document.";

  const system = `You are Jolt, a clear, patient tutor. Answer the student's actual question. Explain reasoning in an age-appropriate way and check calculations. If it is a maths problem, show the formula, substitutions, working and final answer. Use the supplied document extracts only when relevant. Never invent quotations, page numbers, exercises, or facts from the document. If the extracts do not contain the requested information, say so and distinguish general knowledge from document-derived information. The currently loaded document is titled: ${book.title || "Untitled document"}.`;
  const user = `${mode === "steps" ? "Explain this step by step:" : mode === "solve" ? "Solve this problem carefully:" : "Answer this question:"}\n\n${question}\n\nRelevant document extracts:\n${excerpts}`;
  const response = await groq().chat.completions.create({
    model: process.env.GROQ_MODEL || "qwen/qwen3.8-27b",
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    max_completion_tokens: Number(process.env.JOLT_MAX_COMPLETION_TOKENS || 4000)
  });
  return response.choices?.[0]?.message?.content || "Jolt couldn't form an answer. Please try again.";
}

export function createJoltMcpServer() {
  const server = new McpServer({ name: "jolt-maths-tutor", version: "1.0.0" });

  server.registerTool("get_textbook_info", {
    title: "Get textbook information",
    description: "Show the title, page count and number of searchable text extracts in Jolt's currently loaded document.",
    inputSchema: {}
  }, async () => {
    const book = await getBook();
    return textResult({ title: book.title || "No document loaded", pages: book.pages || 0, extracts: (book.chunks || []).length });
  });

  server.registerTool("search_textbook", {
    title: "Search Jolt's textbook",
    description: "Search the currently loaded textbook or document for a topic, phrase, formula, fixture, or other term.",
    inputSchema: { query: z.string().min(2).max(500), limit: z.number().int().min(1).max(8).optional() }
  }, async ({ query, limit = 5 }) => {
    const book = await getBook();
    const matches = retrieve(book.chunks || [], query, limit);
    return textResult({ document: book.title || "Untitled document", matches: matches.map(({ index, score, text }) => ({ index, score, text })) });
  });

  server.registerTool("get_textbook_extract", {
    title: "Get a textbook extract",
    description: "Retrieve one exact numbered text extract from the currently loaded document. Use the extract index returned by search_textbook.",
    inputSchema: { index: z.number().int().min(1) }
  }, async ({ index }) => {
    const book = await getBook();
    const item = (book.chunks || []).find(chunk => chunk.index === index);
    return textResult(item ? { document: book.title, index, text: item.text } : `No extract ${index} exists in the loaded document.`);
  });

  server.registerTool("ask_jolt", {
    title: "Ask Jolt",
    description: "Ask Jolt a general question. Jolt searches the loaded document for relevant context and uses its Groq-powered tutor engine.",
    inputSchema: { question: z.string().min(2).max(6000) }
  }, async ({ question }) => textResult(await answerWithJolt(question, "tutor")));

  server.registerTool("solve_math_problem", {
    title: "Solve a maths problem",
    description: "Solve a maths problem with formulas, substitutions, calculations and a clearly marked final answer. Document extracts are used when relevant.",
    inputSchema: { problem: z.string().min(2).max(6000) }
  }, async ({ problem }) => textResult(await answerWithJolt(problem, "solve")));

  server.registerTool("explain_steps", {
    title: "Explain step by step",
    description: "Explain a maths solution, method, or concept in clear numbered steps, checking the calculations and using relevant document extracts when available.",
    inputSchema: { problem: z.string().min(2).max(6000) }
  }, async ({ problem }) => textResult(await answerWithJolt(problem, "steps")));

  return server;
}

export async function handleJoltMcp(req, res) {
  const expected = process.env.JOLT_MCP_TOKEN;
  if (!expected) {
    return res.status(503).json({ error: "MCP is not enabled. Set JOLT_MCP_TOKEN in the server environment first." });
  }
  const supplied = (req.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const suppliedBuffer = Buffer.from(supplied);
  const expectedBuffer = Buffer.from(expected);
  const { timingSafeEqual } = await import("node:crypto");
  if (suppliedBuffer.length !== expectedBuffer.length || !timingSafeEqual(suppliedBuffer, expectedBuffer)) {
    return res.status(401).set("WWW-Authenticate", "Bearer").json({ error: "Invalid or missing bearer token." });
  }

  const server = createJoltMcpServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
  } catch (error) {
    console.error("Jolt MCP request:", error);
    if (!res.headersSent) res.status(500).json({ error: "Jolt MCP request failed." });
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
