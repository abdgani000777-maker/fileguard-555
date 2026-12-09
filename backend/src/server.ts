import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import http from "http";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import multer from "multer";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { Server } from "socket.io";
import { z } from "zod";
import { prisma } from "./prisma.js";
import { requireAdmin, requireAuth, type AuthRequest } from "./auth.js";
import { getRequestIp, sha256Buffer } from "./utils.js";

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: process.env.CORS_ORIGIN || "http://localhost:5173", credentials: true }
});

app.set("trust proxy", process.env.TRUST_PROXY === "loopback" ? "loopback" : false);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173", credentials: true }));
app.use(express.json({ limit: "60mb" }));
app.use(cookieParser());
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false }));

const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
await fs.mkdir(uploadDir, { recursive: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_FILE_SIZE_MB || 50) * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    const allowed = ["text/plain", "text/csv", "application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.ms-excel", "image/jpeg", "image/png"];
    callback(null, allowed.includes(file.mimetype));
  }
});

async function seedAdmin() {
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) return;
  const existing = await prisma.user.findUnique({ where: { email: process.env.ADMIN_EMAIL } });
  if (!existing) {
    await prisma.user.create({
      data: { fullName: "System Administrator", email: process.env.ADMIN_EMAIL, passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12), role: "ADMIN" }
    });
  }
}
await seedAdmin();

function normalizeUploadName(name: string): string {
  if (/^[\x00-\x7F]*$/.test(name) || !/[ÐÑ\xC0-\xFF]/.test(name)) return name;
  try {
    const decoded = Buffer.from(name, "latin1").toString("utf8");
    if (!decoded.includes("�")) return decoded;
  } catch {
    return name;
  }
  return name;
}

function cookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, maxAge: 8 * 60 * 60 * 1000 };
}

function signToken(user: { id: string; role: "ADMIN" | "STUDENT"; fullName: string; email: string }) {
  return jwt.sign(user, process.env.JWT_SECRET!, { expiresIn: "8h", issuer: "fim-security" });
}

async function writeAudit(req: Request, data: {
  userId?: string; fullName: string; email: string; role: "ADMIN" | "STUDENT";
  fileId?: string; fileName?: string; action: string; description?: string;
  oldSha256?: string; newSha256?: string; ipAddress?: string;
}) {
  await prisma.auditLog.create({
    data: {
      userId: data.userId ?? null, fullName: data.fullName, email: data.email, role: data.role,
      fileId: data.fileId ?? null, fileName: data.fileName ?? null, action: data.action,
      description: data.description || "", oldSha256: data.oldSha256 ?? null, newSha256: data.newSha256 ?? null,
      ipAddress: data.ipAddress ?? getRequestIp(req), result: "SUCCESS"
    }
  });
  if (data.userId) await prisma.ipLog.create({
    data: { userId: data.userId, fileId: data.fileId ?? null, ipAddress: data.ipAddress ?? getRequestIp(req), action: data.action }
  });
}

app.get("/api/health", (_req, res) => res.json({ status: "ok", service: "FIM SECURITY" }));

app.post("/api/auth/register", async (req, res) => {
  const body = z.object({ fullName: z.string().trim().min(2).max(100), email: z.string().trim().email().max(190), password: z.string().min(8).max(128) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: "Тіркелу деректері дұрыс емес.", errors: body.error.issues });
  const existing = await prisma.user.findUnique({ where: { email: body.data.email.toLowerCase() } });
  if (existing) return res.status(409).json({ message: "Бұл email тіркелген." });
  const count = await prisma.user.count({ where: { role: "STUDENT" } });
  const studentId = `STUDENT-${String(count + 1).padStart(4, "0")}`;
  const user = await prisma.user.create({
    data: { fullName: body.data.fullName, email: body.data.email.toLowerCase(), passwordHash: await bcrypt.hash(body.data.password, 12), role: "STUDENT", studentId }
  });
  const existingFiles = await prisma.file.findMany({ select: { id: true } });
  if (existingFiles.length) {
    await prisma.fileShare.createMany({
      data: existingFiles.map(file => ({ fileId: file.id, userId: user.id, canEdit: true })),
      skipDuplicates: true
    });
  }
  await prisma.userSession.create({ data: { userId: user.id, ipAddress: getRequestIp(req), userAgent: req.get("user-agent") || null } });
  const tokenUser = { id: user.id, studentId: user.studentId, role: user.role, fullName: user.fullName, email: user.email };
  res.cookie("token", signToken(tokenUser), cookieOptions());
  res.status(201).json({ user: { ...tokenUser, studentId: user.studentId } });
});

app.post("/api/auth/login", async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: "Email немесе құпиясөз дұрыс емес." });
  const user = await prisma.user.findUnique({ where: { email: body.data.email.toLowerCase() } });
  if (!user || !user.active || !(await bcrypt.compare(body.data.password, user.passwordHash))) return res.status(401).json({ message: "Кіру деректері дұрыс емес немесе аккаунт бұғатталған." });
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await prisma.userSession.create({ data: { userId: user.id, ipAddress: getRequestIp(req), userAgent: req.get("user-agent") || null } });
  await writeAudit(req, { userId: user.id, fullName: user.fullName, email: user.email, role: user.role, action: "LOGIN" });
  const tokenUser = { id: user.id, studentId: user.studentId, role: user.role, fullName: user.fullName, email: user.email };
  res.cookie("token", signToken(tokenUser), cookieOptions());
  res.json({ user: { ...tokenUser, studentId: user.studentId } });
});

app.post("/api/auth/logout", requireAuth, async (req: AuthRequest, res) => {
  await prisma.userSession.updateMany({ where: { userId: req.authUser!.id, closedAt: null }, data: { closedAt: new Date() } });
  res.clearCookie("token");
  res.json({ message: "Жүйеден шықты." });
});

app.get("/api/auth/me", requireAuth, async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.authUser!.id } });
  res.json({ user: user ? { id: user.id, studentId: user.studentId, fullName: user.fullName, email: user.email, role: user.role } : null });
});

app.get("/api/files", requireAuth, async (req: AuthRequest, res) => {
  const files = req.authUser!.role === "ADMIN"
    ? await prisma.file.findMany({ include: { owner: true, versions: { include: { user: true }, orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" } })
    : await prisma.file.findMany({ where: { shares: { some: { userId: req.authUser!.id } } }, include: { owner: true, versions: { where: { userId: req.authUser!.id }, orderBy: { createdAt: "desc" }, take: 1 } }, orderBy: { createdAt: "desc" } });
  res.json(req.authUser!.role === "ADMIN"
    ? files
    : files.map(file => ({ ...file, status: file.versions[0]?.action === "ORIGINAL UPLOADED" ? "INTEGRITY VERIFIED" : file.versions.length ? "MODIFIED" : "INTEGRITY VERIFIED" })));
});

app.post("/api/files", requireAuth, requireAdmin, upload.single("file"), async (req: AuthRequest, res) => {
  if (!req.file) return res.status(400).json({ message: "Файл таңдалмады." });
  const originalName = normalizeUploadName(req.file.originalname);
  const hash = sha256Buffer(req.file.buffer);
  const storedName = `${crypto.randomUUID()}-${originalName}`;
  await fs.writeFile(path.join(uploadDir, storedName), req.file.buffer);
  const file = await prisma.file.create({
    data: { originalName, storedName, description: typeof req.body.description === "string" ? req.body.description : "", mimeType: req.file.mimetype, sizeBytes: req.file.buffer.length, sha256: hash, status: "INTEGRITY VERIFIED", ownerId: req.authUser!.id }
  });
  const students = await prisma.user.findMany({ where: { role: "STUDENT", active: true }, select: { id: true } });
  await prisma.fileShare.createMany({ data: students.map(student => ({ fileId: file.id, userId: student.id, canEdit: true })), skipDuplicates: true });
  await prisma.fileHash.create({ data: { fileId: file.id, sha256: hash, status: "INTEGRITY VERIFIED" } });
  await prisma.fileVersion.create({ data: { fileId: file.id, userId: req.authUser!.id, version: 1, storedName, sha256: hash, sizeBytes: req.file.buffer.length, action: "ORIGINAL UPLOADED", description: "Әкімші түпнұсқасын жүктеді." } });
  await writeAudit(req, { userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: "ADMIN", fileId: file.id, fileName: file.originalName, action: "FILE_UPLOADED", newSha256: hash });
  res.status(201).json(file);
});

app.delete("/api/files/:id", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({
    where: { id: String(req.params.id) },
    include: { versions: { select: { storedName: true } } }
  });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });

  const storedNames = [...new Set([file.storedName, ...file.versions.map(version => version.storedName)])];
  await prisma.$transaction(async tx => {
    await tx.auditLog.create({
      data: {
        userId: req.authUser!.id,
        fullName: req.authUser!.fullName,
        email: req.authUser!.email,
        role: "ADMIN",
        fileId: file.id,
        fileName: file.originalName,
        action: "FILE_DELETED",
        description: "Әкімші файлды және оның нұсқаларын жойды.",
        ipAddress: getRequestIp(req),
        result: "SUCCESS"
      }
    });
    await tx.fileHash.deleteMany({ where: { fileId: file.id } });
    await tx.file.delete({ where: { id: file.id } });
  });

  const cleanupErrors: string[] = [];
  for (const storedName of storedNames) {
    if (path.basename(storedName) !== storedName) {
      cleanupErrors.push(storedName);
      continue;
    }
    try {
      await fs.unlink(path.join(uploadDir, storedName));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        cleanupErrors.push(storedName);
        console.error(`[FileGuard] Could not remove stored file: ${storedName}`, error);
      }
    }
  }
  if (cleanupErrors.length) {
    return res.status(500).json({ message: "Файл жазбасы жойылды, бірақ сақтау орнындағы кейбір файлдарды өшіру мүмкін болмады." });
  }
  res.json({ message: "Файл және оның нұсқалары жойылды." });
});

app.get("/api/files/:id/download", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.sendStatus(404);
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  if (req.authUser!.role !== "ADMIN") {
    const share = await prisma.fileShare.findUnique({ where: { fileId_userId: { fileId: file.id, userId: req.authUser!.id } } });
    if (!share) return res.sendStatus(403);
    const latestVersion = await prisma.fileVersion.findFirst({
      where: { fileId: file.id, userId: req.authUser!.id, action: "FILE_MODIFIED" },
      orderBy: { createdAt: "desc" }
    });
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
    return res.sendFile(path.join(uploadDir, latestVersion?.storedName || file.storedName));
  }
  res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.sendFile(path.join(uploadDir, file.storedName));
});

app.post("/api/files/:id/save", requireAuth, async (req: AuthRequest, res) => {
  if (!req.authUser) return res.sendStatus(401);
  const content = z.object({ content: z.string().optional(), base64: z.string().optional() }).safeParse(req.body);
  if (!content.success || (!content.data.content && !content.data.base64)) return res.status(400).json({ message: "Сақталатын мазмұн қажет." });
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.sendStatus(404);
  const isDocx = file.originalName.toLowerCase().endsWith(".docx");
  const isSpreadsheet = /\.(xlsx|xls|csv)$/i.test(file.originalName);
  const isImage = /\.(png|jpe?g)$/i.test(file.originalName);
  const isPdf = file.originalName.toLowerCase().endsWith(".pdf");
  if (!isDocx && !isSpreadsheet && !isImage && !isPdf && !file.mimeType.startsWith("text/")) {
    return res.status(415).json({ message: "Бұл файл түрін редакциялау қолжетімсіз." });
  }
  if ((isDocx || isPdf || isImage || isSpreadsheet && /\.(xlsx|xls)$/i.test(file.originalName)) && !content.data.base64) {
    return res.status(400).json({ message: "Бұл файлды бинарлық форматта сақтау қажет." });
  }
  if (req.authUser.role !== "ADMIN") {
    const share = await prisma.fileShare.findUnique({ where: { fileId_userId: { fileId: file.id, userId: req.authUser.id } } });
    if (!share?.canEdit) return res.sendStatus(403);
  }
  const buffer = content.data.base64
    ? Buffer.from(content.data.base64, "base64")
    : Buffer.from(content.data.content || "", "utf8");
  const newHash = sha256Buffer(buffer);
  if (newHash === file.sha256) return res.json({ message: "Өзгеріс жоқ.", file });
  const storedName = `${crypto.randomUUID()}-${file.originalName}`;
  await fs.writeFile(path.join(uploadDir, storedName), buffer);
  const previousHash = file.sha256;
  const versionCount = await prisma.fileVersion.count({ where: { fileId: file.id } });
  const ipAddress = getRequestIp(req);
  const [_, savedVersion] = await prisma.$transaction([
    prisma.file.update({ where: { id: file.id }, data: { status: "MODIFIED" } }),
    prisma.fileVersion.create({ data: { fileId: file.id, userId: req.authUser.id, version: versionCount + 1, storedName, sha256: newHash, previousSha256: previousHash, sizeBytes: buffer.length, action: "FILE_MODIFIED", description: "Студент жеке нұсқасын сақтады.", ipAddress } }),
    prisma.fileHash.create({ data: { fileId: file.id, sha256: newHash, status: "MODIFIED" } })
  ]);
  await writeAudit(req, { userId: req.authUser.id, fullName: req.authUser.fullName, email: req.authUser.email, role: req.authUser.role, fileId: file.id, fileName: file.originalName, action: "FILE_MODIFIED", description: "Файл мазмұны өзгертілді.", oldSha256: previousHash, newSha256: newHash, ipAddress });

  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  await Promise.all(admins.map(admin => prisma.notification.create({ data: {
    recipientId: admin.id, fileId: file.id, title: "FILE MODIFICATION DETECTED",
    message: `FILE MODIFICATION DETECTED\nStudent: ${req.authUser!.studentId ?? req.authUser!.id}\nStudent Name: ${req.authUser!.fullName}\nFile: ${file.originalName}\nAction: FILE MODIFIED\nIP Address: ${ipAddress}\nStatus: Modified`,
    metadata: {
      studentId: req.authUser!.studentId ?? req.authUser!.id,
      studentName: req.authUser!.fullName,
      userId: req.authUser!.id,
      userRole: req.authUser!.role,
      fileId: file.id,
      fileName: file.originalName,
      versionId: savedVersion.id,
      action: "FILE_MODIFIED",
      ipAddress,
      oldSha256: previousHash,
      newSha256: newHash,
      status: "MODIFIED",
      modifiedAt: new Date().toISOString()
    }
  }})));
  io.emit("file-modified", { fileId: file.id, fileName: file.originalName, studentName: req.authUser.fullName, ipAddress, oldSha256: previousHash, newSha256: newHash });
  res.json({ message: "Өзгеріс жеке нұсқа ретінде сақталды.", sha256: newHash });
});

app.get("/api/files/:id/versions", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.sendStatus(404);
  if (req.authUser!.role !== "ADMIN") {
    const share = await prisma.fileShare.findUnique({ where: { fileId_userId: { fileId: file.id, userId: req.authUser!.id } } });
    if (!share) return res.sendStatus(403);
  }
  const versions = await prisma.fileVersion.findMany({
    where: req.authUser!.role === "ADMIN" ? { fileId: file.id } : { fileId: file.id, userId: req.authUser!.id },
    include: { user: { select: { id: true, fullName: true, studentId: true } } },
    orderBy: { createdAt: "desc" }
  });
  res.json(versions);
});

app.get("/api/files/:id/compare/:versionId", requireAuth, async (req: AuthRequest, res) => {
  if (req.authUser!.role !== "ADMIN") return res.sendStatus(403);
  const [file, version] = await Promise.all([
    prisma.file.findUnique({ where: { id: String(req.params.id) } }),
    prisma.fileVersion.findUnique({ where: { id: String(req.params.versionId) } })
  ]);
  if (!file || !version || version.fileId !== file.id) return res.sendStatus(404);
  const original = await fs.readFile(path.join(uploadDir, (await prisma.fileVersion.findFirst({ where: { fileId: file.id, action: "ORIGINAL UPLOADED" } }))?.storedName || file.storedName));
  const modified = await fs.readFile(path.join(uploadDir, version.storedName));
  res.json({ original: original.toString("utf8"), modified: modified.toString("utf8") });
});

app.post("/api/files/:id/restore", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.sendStatus(404);
  const original = await prisma.fileVersion.findFirst({ where: { fileId: file.id, action: "ORIGINAL UPLOADED" } });
  if (!original) return res.status(404).json({ message: "Түпнұсқа табылмады." });
  const buffer = await fs.readFile(path.join(uploadDir, original.storedName));
  const newStoredName = `${crypto.randomUUID()}-${file.originalName}`;
  await fs.writeFile(path.join(uploadDir, newStoredName), buffer);
  await prisma.$transaction([
    prisma.file.update({ where: { id: file.id }, data: { storedName: newStoredName, sha256: original.sha256, sizeBytes: buffer.length, status: "RESTORED" } }),
    prisma.fileVersion.create({ data: { fileId: file.id, userId: req.authUser!.id, version: (await prisma.fileVersion.count({ where: { fileId: file.id } })) + 1, storedName: newStoredName, sha256: original.sha256, previousSha256: file.sha256, sizeBytes: buffer.length, action: "RESTORED", description: "Түпнұсқа қалпына келтірілді." } })
  ]);
  await writeAudit(req, { userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: "ADMIN", fileId: file.id, fileName: file.originalName, action: "FILE_RESTORED", oldSha256: file.sha256, newSha256: original.sha256 });
  res.json({ message: "Түпнұсқа қалпына келтірілді." });
});

app.get("/api/admin/dashboard", requireAuth, requireAdmin, async (_req, res) => {
  const [students, files, versions, modified, notifications, recentActivity] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.file.count(),
    prisma.fileVersion.count(),
    prisma.file.count({ where: { status: "MODIFIED" } }),
    prisma.notification.count({ where: { read: false } }),
    prisma.auditLog.findMany({ include: { file: true }, orderBy: { createdAt: "desc" }, take: 12 })
  ]);
  res.json({ students, files, versions, modified, unreadNotifications: notifications, integrityVerified: files - modified, recentActivity });
});

app.get("/api/admin/users", requireAuth, requireAdmin, async (_req, res) => {
  const users = await prisma.user.findMany({ where: { role: "STUDENT" }, include: { ipLogs: { orderBy: { createdAt: "desc" }, take: 5 }, auditLogs: { orderBy: { createdAt: "desc" }, take: 5 } }, orderBy: { createdAt: "desc" } });
  res.json(users);
});

app.post("/api/admin/users/:id/status", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const body = z.object({ active: z.boolean() }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ message: "Қате мәртебе." });
  await prisma.user.update({ where: { id: String(req.params.id) }, data: { active: body.data.active } });
  res.json({ message: body.data.active ? "Студент белсендірілді." : "Студент бұғатталды." });
});

app.get("/api/activity", requireAuth, async (req: AuthRequest, res) => {
  const logs = await prisma.auditLog.findMany({
    where: req.authUser!.role === "ADMIN" ? undefined : { userId: req.authUser!.id },
    include: {
      file: true,
      user: { select: { id: true, studentId: true, fullName: true, role: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 100
  });
  res.json(logs);
});

app.get("/api/notifications", requireAuth, async (req: AuthRequest, res) => {
  const notifications = await prisma.notification.findMany({
    where: { recipientId: req.authUser!.id }, include: { file: true }, orderBy: { createdAt: "desc" }
  });
  res.json(notifications);
});

app.post("/api/notifications/:id/read", requireAuth, async (req: AuthRequest, res) => {
  const notification = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
  if (!notification || notification.recipientId !== req.authUser!.id) return res.sendStatus(404);
  await prisma.notification.update({ where: { id: notification.id }, data: { read: true } });
  res.json({ message: "Хабарлама оқылды." });
});

app.post("/api/notifications/read-all", requireAuth, async (req: AuthRequest, res) => {
  await prisma.notification.updateMany({
    where: { recipientId: req.authUser!.id, read: false },
    data: { read: true }
  });
  res.json({ message: "Барлық хабарламалар оқылды." });
});

app.get("/api/profile", requireAuth, async (req: AuthRequest, res) => {
  const [user, sessions, ipLogs] = await Promise.all([
    prisma.user.findUnique({ where: { id: req.authUser!.id } }),
    prisma.userSession.findMany({ where: { userId: req.authUser!.id }, orderBy: { openedAt: "desc" }, take: 20 }),
    prisma.ipLog.findMany({ where: { userId: req.authUser!.id }, orderBy: { createdAt: "desc" }, take: 50 })
  ]);
  res.json({ user, sessions, ipLogs });
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof z.ZodError) return res.status(400).json({ message: "Жіберілген деректер дұрыс емес.", errors: error.issues });
  console.error(error);
  res.status(500).json({ message: "Серверде қате орын алды." });
});

if (process.env.NODE_ENV === "production") {
  const frontendDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/dist");
  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api") || req.path.startsWith("/socket.io")) return next();
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

const port = Number(process.env.PORT || 4000);
server.listen(port, "0.0.0.0", () => console.log(`FIM SECURITY backend ${port} портында іске қосылды.`));
