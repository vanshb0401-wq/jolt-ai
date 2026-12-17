import "dotenv/config";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import OpenAI from "openai";
import pdfParse from "pdf-parse";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { initializeApp, cert, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const publicDir = path.join(root, "public");
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, "data"));
const fixedDir = path.join(dataDir, "fixed");
const usersDir = path.join(dataDir, "users");
const tempDir = path.join(dataDir, "tmp");
const fixedIndexPath = path.join(fixedDir, "textbook.json");
const app = express();
app.set("trust proxy", 1);

const allowedOrigins = [
  "https://luxury-gumption-92086c.netlify.app",
  ...(process.env.ALLOWED_ORIGINS || "").split(",").map(v => v.trim()).filter(Boolean)
];
const previewOrigin = /^https:\/\/[a-z0-9-]+--luxury-gumption-92086c\.netlify\.app$/i;

app.use((req,res,next) => {
  const origin = req.headers.origin;
  const allowed = !origin || allowedOrigins.includes(origin) || previewOrigin.test(origin);
  if (origin && allowed) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary","Origin");
    res.setHeader("Access-Control-Allow-Methods","GET, POST, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization, X-Jolt-Admin-Token");
  }
  if (req.method === "OPTIONS") return res.sendStatus(allowed ? 204 : 403);
  if (!allowed) return res.status(403).json({error:"This website is not allowed to access Jolt."});
  next();
});
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:"2mb"}));
app.use(express.static(publicDir));
app.use("/api/",rateLimit({windowMs:60000,limit:40,standardHeaders:true,legacyHeaders:false}));

const MAX_PDF_BYTES = 350 * 1024 * 1024;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
await Promise.all([fixedDir,usersDir,tempDir].map(p => fs.mkdir(p,{recursive:true})));

if (!getApps().length && process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
  try {
    initializeApp({credential:cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))});
  } catch (e) { console.error("Firebase Admin setup failed:",e.message); }
}

async function requireAuth(req,res,next) {
  try {
    if (!getApps().length) return res.status(503).json({error:"Google sign-in is not configured on the server yet."});
    const h = req.headers.authorization || "";
    if (!h.startsWith("Bearer ")) return res.status(401).json({error:"Please sign in with Google."});
    req.user = await getAuth().verifyIdToken(h.slice(7));
    next();
  } catch (e) {
    console.warn("Authentication rejected:",e.message);
    res.status(401).json({error:"Your sign-in has expired. Please sign in again."});
  }
}
function requireAdmin(req,res,next) {
  const expected = process.env.JOLT_ADMIN_UPLOAD_TOKEN || "";
  const supplied = req.get("X-Jolt-Admin-Token") || "";
  if (!expected) return res.status(503).json({error:"The fixed-book upload token is not configured."});
  const a=Buffer.from(expected), b=Buffer.from(supplied);
  if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return res.status(403).json({error:"Not authorized to update the shared textbook."});
  next();
}

const pdfUpload = multer({
  storage:multer.diskStorage({
    destination:(_req,_file,cb)=>cb(null,tempDir),
    filename:(_req,_file,cb)=>cb(null,`${crypto.randomUUID()}.pdf`)
  }),
  limits:{fileSize:MAX_PDF_BYTES,files:1},
  fileFilter:(_req,file,cb)=>{
    const ok=file.mimetype==="application/pdf" || /\.pdf$/i.test(file.originalname);
    cb(ok?null:new Error("Please upload a PDF file."),ok);
  }
});
const imageUpload = multer({
  storage:multer.diskStorage({
    destination:(_req,_file,cb)=>cb(null,tempDir),
    filename:(_req,file,cb)=>cb(null,`${crypto.randomUUID()}${path.extname(file.originalname).slice(0,10)}`)
  }),
  limits:{fileSize:MAX_IMAGE_BYTES,files:1},
  fileFilter:(_req,file,cb)=>{
    const ok=file.mimetype.startsWith("image/");
    cb(ok?null:new Error("Attach an image, or use Add textbook PDF for PDFs."),ok);
  }
});
const groq = () => {
  if (!process.env.GROQ_API_KEY) throw new Error("The server is missing GROQ_API_KEY. Add it to Railway Variables.");
  return new OpenAI({apiKey:process.env.GROQ_API_KEY,baseURL:"https://api.groq.com/openai/v1"});
};
function splitIntoChunks(text,size=1400,overlap=180) {
  const clean=String(text||"").replace(/\r/g,"").replace(/[ \t]+/g," ").replace(/\n{3,}/g,"\n\n").trim();
  const chunks=[];
  for(let start=0;start<clean.length;start+=size-overlap) {
    const part=clean.slice(start,start+size).trim();
    if(part.length>80) chunks.push({text:part,index:chunks.length+1});
  }
  return chunks;
}
function terms(s) { return (String(s||"").toLowerCase().match(/[a-z0-9]+/g)||[]).filter(x=>x.length>2); }
function retrieve(chunks,question,count=5) {
  const q=new Set(terms(question));
  return (chunks||[]).map(c=>({...c,score:terms(c.text).reduce((n,w)=>n+(q.has(w)?1:0),0)}))
    .filter(c=>c.score>0).sort((a,b)=>b.score-a.score).slice(0,count);
}
async function readJson(file,fallback) {
  try { return JSON.parse(await fs.readFile(file,"utf8")); } catch { return fallback; }
}
async function readFixedBook() {
  return readJson(fixedIndexPath,{title:"STP Mathematics 9 · Third Edition",pages:0,chunks:[]});
}
function safeName(name) {
  return path.basename(String(name||"student-book.pdf")).replace(/[^\w.\- ()]/g,"_").slice(0,120);
}
async function indexPdf(filePath,originalName) {
  const buffer=await fs.readFile(filePath);
  if(buffer.subarray(0,5).toString()!=="%PDF-") throw new Error("This file does not appear to be a valid PDF.");
  const parsed=await pdfParse(buffer);
  const chunks=splitIntoChunks(parsed.text||"");
  if(!chunks.length) throw new Error("I couldn't extract selectable text. This PDF may be scanned; it needs OCR before indexing.");
  return {title:safeName(originalName),pages:parsed.numpages||0,chunks,importedAt:new Date().toISOString()};
}
async function userBooks(uid) {
  const dir=path.join(usersDir,uid,"books");
  await fs.mkdir(dir,{recursive:true});
  const files=(await fs.readdir(dir)).filter(n=>n.endsWith(".json"));
  const result=[];
  for(const f of files) {
    const b=await readJson(path.join(dir,f),null);
    if(b) result.push({id:f.slice(0,-5),...b});
  }
  return result;
}
async function removeTemp(file) { if(file?.path) await fs.unlink(file.path).catch(()=>{}); }

app.get("/api/health",async(_req,res)=>{
  const book=await readFixedBook();
  const loaded=(book.chunks||[]).length>0;
  res.json({ok:true,service:"Jolt",fixedTextbookLoaded:loaded,textbookLoaded:loaded,textbookChunks:(book.chunks||[]).length,authenticationConfigured:getApps().length>0});
});
app.get("/api/my-textbooks",requireAuth,async(req,res)=>{
  const books=await userBooks(req.user.uid);
  res.json({ok:true,books:books.map(({id,title,pages,chunks,importedAt})=>({id,title,pages,chunks:chunks.length,importedAt}))});
});
app.post("/api/textbook",requireAuth,pdfUpload.single("file"),async(req,res)=>{
  try {
    if(!req.file) return res.status(400).json({error:"Choose a PDF textbook."});
    const record=await indexPdf(req.file.path,req.file.originalname);
    const id=crypto.randomUUID();
    const dir=path.join(usersDir,req.user.uid,"books");
    await fs.mkdir(dir,{recursive:true});
    await fs.rename(req.file.path,path.join(dir,`${id}.pdf`));
    await fs.writeFile(path.join(dir,`${id}.json`),JSON.stringify(record),"utf8");
    res.json({ok:true,id,title:record.title,pages:record.pages,chunks:record.chunks.length});
  } catch(e) {
    console.error("Personal textbook import:",e);
    res.status(422).json({error:e.message||"Textbook import failed."});
  } finally { await removeTemp(req.file); }
});
app.delete("/api/textbook/:id",requireAuth,async(req,res)=>{
  const id=String(req.params.id||"");
  if(!/^[a-f0-9-]{20,}$/i.test(id)) return res.status(400).json({error:"Invalid textbook ID."});
  const dir=path.join(usersDir,req.user.uid,"books");
  await Promise.all([fs.unlink(path.join(dir,`${id}.pdf`)).catch(()=>{}),fs.unlink(path.join(dir,`${id}.json`)).catch(()=>{})]);
  res.json({ok:true});
});
app.post("/api/admin/fixed-textbook",requireAdmin,pdfUpload.single("file"),async(req,res)=>{
  try {
    if(!req.file) return res.status(400).json({error:"Choose the STP Mathematics 9 PDF."});
    const record=await indexPdf(req.file.path,req.file.originalname);
    record.title="STP Mathematics 9 · Third Edition";
    await fs.writeFile(fixedIndexPath,JSON.stringify(record),"utf8");
    res.json({ok:true,title:record.title,pages:record.pages,chunks:record.chunks.length});
  } catch(e) {
    console.error("Fixed textbook import:",e);
    res.status(422).json({error:e.message||"Fixed textbook import failed."});
  } finally { await removeTemp(req.file); }
});
app.post("/api/chat",requireAuth,imageUpload.single("file"),async(req,res)=>{
  try {
    const message=String(req.body.message||"").trim();
    if(!message&&!req.file) return res.status(400).json({error:"Type a question or attach an image."});
    let history=[]; try { history=JSON.parse(req.body.history||"[]"); } catch {}
    const selectedChapter=String(req.body.chapter||"");
    const fixed=await readFixedBook();
    const personal=await userBooks(req.user.uid);
    const personalChunks=personal.flatMap(b=>b.chunks||[]);
    const query=`${selectedChapter} ${message}`;
    const matches=[
      ...retrieve(fixed.chunks,query,5).map((m,i)=>`[Shared STP textbook extract ${i+1}]\n${m.text}`),
      ...retrieve(personalChunks,query,5).map((m,i)=>`[This student's own PDF extract ${i+1}]\n${m.text}`)
    ];
    const context=matches.join("\n\n")||"No matching passage was found in the available PDFs. Do not claim an answer comes from a textbook.";
    const system=`You are Jolt, a patient, encouraging, maths-only tutor for students studying STP Mathematics 9, Third Edition.
Only answer mathematics questions and questions about using this maths tutor. For unrelated topics, politely say Jolt is a maths tutor and invite a maths question.
${selectedChapter?`The student's selected chapter is: ${selectedChapter}.`:"No chapter is selected. Identify the topic and teach it directly."}
Teach at Class 9 level. For worked problems, use clear numbered steps, state the formula, substitute values, explain reasoning, check arithmetic, and state the final answer.
For simple calculations, answer directly in plain text (for example, 1 + 1 = 2). Do not wrap simple answers in LaTeX dollar signs. Prefer readable symbols such as ×, ÷, √ and ≤. Use LaTeX only when genuinely helpful for complex expressions.
Use textbook extracts when relevant. Never invent exact textbook wording, page numbers, exercise answers, or facts. If an exact textbook answer is not in the extracts, say so and ask for the relevant page or a clear photo. You may still explain the general method and label it as a general explanation.
Be friendly and natural, with occasional light phrases like "Nice" or "Let's break it down", but avoid excessive slang.
Available textbook extracts:\n${context}`;
    const messages=[{role:"system",content:system}];
    for(const item of (Array.isArray(history)?history.slice(-8):[])) {
      if(item&&["user","assistant"].includes(item.role)&&typeof item.content==="string")
        messages.push({role:item.role,content:item.content.slice(0,4000)});
    }
    const content=[];
    if(message) content.push({type:"text",text:message});
    if(req.file) {
      const image=await fs.readFile(req.file.path);
      content.push({type:"image_url",image_url:{url:`data:${req.file.mimetype};base64,${image.toString("base64")}`}});
    }
    messages.push({role:"user",content:content.length===1&&content[0].type==="text"?message:content});
    const response=await groq().chat.completions.create({
      model:process.env.GROQ_MODEL||"qwen/qwen3.8-27b",
      messages,max_completion_tokens:Number(process.env.JOLT_MAX_COMPLETION_TOKENS||4000)
    });
    res.json({reply:response.choices?.[0]?.message?.content||"I couldn't form an answer. Please try again."});
  } catch(e) {
    console.error("Jolt chat:",e);
    const status=e.status&&e.status>=400&&e.status<600?e.status:500;
    res.status(status).json({error:e.message||"Jolt couldn't answer just now."});
  } finally { await removeTemp(req.file); }
});
app.use((err,_req,res,_next)=>{
  console.error("Request error:",err);
  if(err.code==="LIMIT_FILE_SIZE") return res.status(413).json({error:"The PDF limit is 350 MB and the image limit is 12 MB."});
  res.status(400).json({error:err.message||"Upload failed."});
});
const port=Number(process.env.PORT||3000);
app.listen(port,()=>console.log(`Jolt is running on port ${port}`));
