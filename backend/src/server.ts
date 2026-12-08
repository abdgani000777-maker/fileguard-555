import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import http from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import path from "path";
import fs from "fs/promises";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { fileURLToPath } from "url";
import { z } from "zod";
import { prisma } from "./prisma.js";
import { requireAuth, requireAdmin, type AuthRequest } from "./middleware/auth.js";
import { requireSameOrigin } from "./middleware/security.js";
import { createSocketServer } from "./sockets.js";
import { authRouter } from "./routes/auth.js";
import { filesRouter } from "./routes/files.js";
import { adminRouter } from "./routes/admin.js";
import { activityRouter } from "./routes/activity.js";
import { reportsRouter } from "./routes/reports.js";
import { systemRouter } from "./routes/system.js";
import { sha256Buffer } from "./utils/hash.js";
import { writeAudit } from "./utils/audit.js";
import { getRequestIp } from "./utils/ip.js";
import { describeFileChanges } from "./utils/document-diff.js";
import { notifyAdminsOfFileChange } from "./utils/file-notifications.js";

const app = express();
const httpServer = http.createServer(app);
const io = createSocketServer(httpServer);

app.set("trust proxy", process.env.TRUST_PROXY === "loopback" ? "loopback" : false);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());
app.use(requireSameOrigin);
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false }));

app.use("/api/auth", authRouter);
app.use("/api/files", filesRouter);
app.use("/api/admin", adminRouter);
app.use("/api/activity", activityRouter);
app.use("/api/reports", reportsRouter);
app.use("/api", systemRouter);

app.get("/api/users", requireAuth, requireAdmin, async (_req, res) => {
  const users = await prisma.user.findMany({
    where: { role: "STUDENT" },
    select: { id: true, fullName: true, email: true, createdAt: true, lastLoginAt: true }
  });
  res.json(users);
});

app.get("/api/notifications", requireAuth, async (req: AuthRequest, res) => {
  const notifications = await prisma.notification.findMany({
    where: { recipientId: req.authUser!.id },
    include: { file: { select: { id: true, originalName: true } } },
    orderBy: { createdAt: "desc" }
  });
  res.json(notifications);
});

app.post("/api/notifications/:id/read", requireAuth, async (req: AuthRequest, res) => {
  const notification = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
  if (!notification || notification.recipientId !== req.authUser!.id) return res.status(404).json({ message: "Хабарлама табылмады." });
  await prisma.notification.update({ where: { id: notification.id }, data: { read: true } });
  res.json({ message: "Хабарлама оқылды деп белгіленді." });
});

app.post("/api/notifications/read-all", requireAuth, async (req: AuthRequest, res) => {
  await prisma.notification.updateMany({ where: { recipientId: req.authUser!.id, read: false }, data: { read: true } });
  res.json({ message: "Барлық хабарламалар оқылды." });
});

app.get("/api/files/:id/onlyoffice", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });
  const serverUrl = process.env.ONLYOFFICE_SERVER_URL?.replace(/\/$/, "");
  if (!serverUrl) return res.status(503).json({ message: "ONLYOFFICE Docs конфигурацияланбаған." });
  const extension = path.extname(file.originalName).slice(1).toLowerCase();
  const documentType = extension === "docx" ? "word" : ["xlsx", "xls"].includes(extension) ? "cell" : null;
  if (!documentType) return res.status(415).json({ message: "Бұл файл түрі ONLYOFFICE өңдеуіне қолдау көрсетпейді." });
  const permission = req.authUser!.role === "ADMIN" ? true : await (async () => {
    const p = await prisma.filePermission.findUnique({ where: { fileId_userId: { fileId: file.id, userId: req.authUser!.id } } });
    return !!p?.canEdit && !p.suspended;
  })();
  if (!permission) return res.status(403).json({ message: "Құжатты өңдеуге рұқсат жоқ." });
  const lock = await prisma.documentLock.findUnique({ where: { fileId: file.id } });
  if (!lock || lock.userId !== req.authUser!.id || lock.expiresAt < new Date()) {
    return res.status(409).json({ message: "Құжатты өңдеу құлпы жоқ немесе мерзімі аяқталған." });
  }
  const officeSecret = process.env.ONLYOFFICE_JWT_SECRET;
  if (!officeSecret) return res.status(503).json({ message: "ONLYOFFICE JWT құпия кілті бапталмаған." });
  const documentToken = jwt.sign({ fileId: file.id, userId: req.authUser!.id, purpose: "file-document" }, process.env.JWT_SECRET!, { expiresIn: "1h", issuer: "fileguard" });
  const key = `${file.id.replace(/-/g, "")}${req.authUser!.id.replace(/-/g, "")}${file.sha256.slice(0, 16)}${lock.token.replace(/-/g, "")}`;
  const config = {
    documentServerUrl: serverUrl,
    documentType,
    document: {
      fileType: extension,
      key,
      title: file.originalName,
      url: `${process.env.BACKEND_URL || "http://localhost:4000"}/api/files/${file.id}/document?token=${encodeURIComponent(documentToken)}`
    },
    editorConfig: {
      callbackUrl: process.env.ONLYOFFICE_CALLBACK_URL,
      mode: "edit",
      lang: "kk-KZ",
      user: { id: req.authUser!.id, name: req.authUser!.fullName }
    }
  };
  res.json({ ...config, token: jwt.sign(config, officeSecret) });
});

app.get("/api/files/:id/document", async (req, res) => {
  if (typeof req.query.token === "string") {
    try {
      const payload = jwt.verify(req.query.token, process.env.JWT_SECRET!, { issuer: "fileguard" }) as { fileId: string; purpose: string };
      if (payload.purpose !== "file-document" || payload.fileId !== String(req.params.id)) return res.sendStatus(403);
    } catch {
      return res.sendStatus(403);
    }
  } else {
    return res.sendStatus(401);
  }
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.sendStatus(404);
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.sendFile(path.resolve(process.env.UPLOAD_DIR || "uploads", file.storedName));
});

app.post("/api/onlyoffice/callback", async (req, res) => {
  const token = (typeof req.body?.token === "string" ? req.body.token : "") ||
    req.get("authorization")?.replace(/^Bearer\s+/i, "");
  const officeSecret = process.env.ONLYOFFICE_JWT_SECRET;
  if (!token || !officeSecret) return res.status(401).json({ error: 1 });
  let claims: jwt.JwtPayload;
  try {
    claims = jwt.verify(token, officeSecret) as jwt.JwtPayload;
  } catch {
    return res.status(401).json({ error: 1 });
  }
  const body = z.object({ key: z.string(), status: z.number(), url: z.string().optional() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 1 });
  if (claims.key !== body.data.key || claims.status !== body.data.status) return res.status(401).json({ error: 1 });
  if (body.data.status !== 2 && body.data.status !== 6) return res.json({ error: 0 });
  if (!body.data.url) return res.json({ error: 1 });
  let keyParts: unknown;
  if (/^[a-f0-9]{112}$/i.test(body.data.key)) {
    const formatUuid = (hex: string) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    keyParts = [
      formatUuid(body.data.key.slice(0, 32)),
      formatUuid(body.data.key.slice(32, 64)),
      body.data.key.slice(64, 80),
      formatUuid(body.data.key.slice(80, 112))
    ];
  } else if (body.data.key.includes(".")) {
    keyParts = body.data.key.split(".");
  } else {
    try {
      keyParts = JSON.parse(Buffer.from(body.data.key, "base64url").toString("utf8"));
    } catch {
      return res.status(400).json({ error: 1 });
    }
  }
  if (!Array.isArray(keyParts) || (keyParts.length !== 3 && keyParts.length !== 4) || keyParts.some(part => typeof part !== "string")) {
    return res.status(400).json({ error: 1 });
  }
  const [fileId, userId, baseSha, sessionToken] = keyParts as string[];
  if (!/^[a-f0-9]{12}(?:[a-f0-9]{4})?$/i.test(baseSha)) return res.status(400).json({ error: 1 });
  const file = await prisma.file.findUnique({ where: { id: fileId } });
  if (!file) return res.json({ error: 1 });
  const changedUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!changedUser) return res.json({ error: 1 });
  const permission = changedUser.role === "ADMIN" ? null : await prisma.filePermission.findUnique({
    where: { fileId_userId: { fileId: file.id, userId: changedUser.id } }
  });
  if (changedUser.role !== "ADMIN" && (!permission?.canEdit || permission.suspended)) return res.json({ error: 1 });
  const lock = await prisma.documentLock.findUnique({ where: { fileId: file.id } });
  if (lock && lock.expiresAt > new Date() &&
    (lock.userId !== changedUser.id || (sessionToken !== undefined && lock.token !== sessionToken))) {
    return res.json({ error: 1 });
  }
  const response = await fetch(body.data.url);
  if (!response.ok) return res.json({ error: 1 });
  const buffer = Buffer.from(await response.arrayBuffer());
  const oldSha256 = file.sha256;
  const newSha256 = sha256Buffer(buffer);
  if (newSha256 === oldSha256) {
    if (body.data.status === 2 && sessionToken && lock?.token === sessionToken) {
      await prisma.documentLock.deleteMany({ where: { id: lock.id, token: sessionToken } });
    }
    return res.json({ error: 0 });
  }
  if (!oldSha256.startsWith(baseSha)) return res.json({ error: 1 });
  const oldBuffer = await fs.readFile(path.resolve(process.env.UPLOAD_DIR || "uploads", file.storedName));
  if (sha256Buffer(oldBuffer) !== oldSha256) return res.json({ error: 1 });
  const changeDescription = await describeFileChanges(file.originalName, oldBuffer, buffer);
  const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
  const storedName = `${crypto.randomUUID()}-${file.originalName}`;
  await fs.writeFile(path.join(uploadDir, storedName), buffer);
  const saveResult = await prisma.$transaction(async tx => {
    const currentFile = await tx.file.findUnique({ where: { id: file.id } });
    if (!currentFile) return "conflict";
    const currentLock = await tx.documentLock.findUnique({ where: { fileId: file.id } });
    if (currentFile.sha256 === newSha256) {
      if (body.data.status === 2 && sessionToken && currentLock?.token === sessionToken) {
        await tx.documentLock.deleteMany({ where: { id: currentLock.id, token: sessionToken } });
      }
      return "already-saved";
    }
    if (currentFile.sha256 !== oldSha256) return "conflict";

    if (currentLock && currentLock.expiresAt > new Date() &&
      (currentLock.userId !== changedUser.id || (sessionToken !== undefined && currentLock.token !== sessionToken))) {
      return "conflict";
    }
    const currentPermission = changedUser.role === "ADMIN" ? null : await tx.filePermission.findUnique({
      where: { fileId_userId: { fileId: file.id, userId: changedUser.id } }
    });
    if (changedUser.role !== "ADMIN" && (!currentPermission?.canEdit || currentPermission.suspended)) return "conflict";

    const updated = await tx.file.updateMany({
      where: { id: file.id, sha256: oldSha256 },
      data: { storedName, sha256: newSha256, sizeBytes: buffer.length }
    });
    if (updated.count !== 1) return "conflict";

    await tx.fileVersion.create({ data: {
      fileId: file.id, version: `1.${await tx.fileVersion.count({ where: { fileId: file.id } })}`,
      storedName, sha256: newSha256, previousSha256: oldSha256, sizeBytes: buffer.length,
      action: "FILE_SAVED_BY_ONLYOFFICE", description: changeDescription,
      ipAddress: currentLock?.ipAddress ?? null, userId: changedUser.id
    }});
    if (body.data.status === 2 && sessionToken && currentLock?.token === sessionToken) {
      await tx.documentLock.deleteMany({ where: { id: currentLock.id, token: sessionToken } });
    }
    return "saved";
  });
  if (saveResult === "conflict") {
    await fs.unlink(path.join(uploadDir, storedName));
    return res.json({ error: 1 });
  }
  if (saveResult === "already-saved") {
    await fs.unlink(path.join(uploadDir, storedName));
    return res.json({ error: 0 });
  }
  await writeAudit({ req, userId: changedUser.id, fullName: changedUser.fullName, email: changedUser.email, role: changedUser.role, fileId: file.id, fileName: file.originalName, action: "FILE_SAVED_BY_ONLYOFFICE", description: changeDescription, oldSha256, newSha256, ipAddress: lock?.ipAddress });
  await notifyAdminsOfFileChange({
    req, userId: changedUser.id, fullName: changedUser.fullName, email: changedUser.email,
    fileId: file.id, fileName: file.originalName, action: "FILE_SAVED_BY_ONLYOFFICE",
    changeDescription, oldSha256, newSha256, ipAddress: lock?.ipAddress ?? getRequestIp(req)
  });
  res.json({ error: 0 });
});

if (process.env.NODE_ENV === "production") {
  const frontendDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/dist");
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path === "/api" || req.path.startsWith("/api/") || req.path === "/socket.io" || req.path.startsWith("/socket.io/")) {
      return next();
    }
    res.sendFile(path.join(frontendDist, "index.html"), error => {
      if (error) next(error);
    });
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) return res.status(400).json({ message: "Жіберілген деректер дұрыс емес.", errors: error.issues });
  const message = error instanceof Error ? error.message : "Белгісіз сервер қатесі.";
  console.error("[FileGuard]", message);
  return res.status(500).json({ message: message.includes("Unexpected field") ? "Файлдарды жүктеу қатесі." : "Серверде қате орын алды." });
});

io.on("connection", () => undefined);

const port = Number(process.env.PORT || 4000);
httpServer.listen(port, "0.0.0.0", () => {
  console.log(`FileGuard backend ${port} портында іске қосылды.`);
});
