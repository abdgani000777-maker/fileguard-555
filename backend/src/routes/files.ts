import { Router } from "express";
import multer from "multer";
import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { diffWords } from "diff";
import { z } from "zod";
import { prisma } from "../prisma.js";
import { requireAuth, requireAdmin, type AuthRequest } from "../middleware/auth.js";
import { sha256Buffer, sha256File } from "../utils/hash.js";
import { writeAudit } from "../utils/audit.js";
import { getRequestIp } from "../utils/ip.js";
import { describeFileChanges } from "../utils/document-diff.js";
import { notifyAdminsOfFileChange } from "../utils/file-notifications.js";

export const filesRouter = Router();
const uploadDir = path.resolve(process.env.UPLOAD_DIR || "uploads");
await fs.mkdir(uploadDir, { recursive: true });
const maxBytes = (Number(process.env.MAX_FILE_SIZE_MB || 50) * 1024 * 1024);

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8",
  limits: { fileSize: maxBytes, files: 10 },
  fileFilter: (_req, file, cb) => {
    const allowed = /\.(docx|xlsx|xls|pdf|txt|png|jpg|jpeg|zip)$/i.test(file.originalname);
    if (!allowed) return cb(new Error("Қолдау көрсетілмейтін файл форматы."));
    return cb(null, true);
  }
});

async function hasPermission(userId: string, role: string, fileId: string, kind: "view" | "edit" | "download") {
  if (role === "ADMIN") return true;
  const permission = await prisma.filePermission.findUnique({ where: { fileId_userId: { fileId, userId } } });
  if (!permission || permission.suspended) return false;
  return kind === "view" ? permission.canView : kind === "edit" ? permission.canEdit : permission.canDownload;
}

async function saveStoredBuffer(originalName: string, buffer: Buffer) {
  const storedName = `${randomUUID()}-${originalName.normalize("NFC")}`;
  await fs.writeFile(path.join(uploadDir, storedName), buffer);
  return storedName;
}

function safeStoredName(storedName: string) {
  return path.basename(storedName);
}

async function nextVersion(fileId: string) {
  const count = await prisma.fileVersion.count({ where: { fileId } });
  return `1.${count}`;
}

filesRouter.post("/upload", requireAuth, requireAdmin, upload.array("files", 10), async (req: AuthRequest, res, next) => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files?.length) return res.status(400).json({ message: "Жүктелетін файл таңдалмады." });
    const description = String(req.body.description || "").trim().slice(0, 1000);
    const canView = req.body.canView === "true";
    const canEdit = req.body.canEdit === "true";
    const canDownload = req.body.canDownload === "true";
    let recipientIds: unknown = [];
    try {
      recipientIds = req.body.recipientIds ? JSON.parse(String(req.body.recipientIds)) : [];
    } catch {
      return res.status(400).json({ message: "Студент тізімі қате." });
    }
    if (!Array.isArray(recipientIds) || recipientIds.some(id => typeof id !== "string")) {
      return res.status(400).json({ message: "Студент тізімі қате." });
    }
    const shareAll = req.body.shareAll === "true" || (req.body.shareAll === undefined && recipientIds.length === 0);
    if (!shareAll && recipientIds.length === 0) {
      return res.status(400).json({ message: "Файлды тарату үшін студент таңдаңыз немесе барлық студентке тарату белгісін қосыңыз." });
    }
    const recipients = await prisma.user.findMany({
      where: shareAll ? { role: "STUDENT" } : { id: { in: recipientIds as string[] }, role: "STUDENT" },
      select: { id: true }
    });

    const created = [];
    for (const uploaded of files) {
      const originalName = uploaded.originalname.normalize("NFC");
      const storedName = await saveStoredBuffer(originalName, uploaded.buffer);
      const sha256 = sha256Buffer(uploaded.buffer);
      const file = await prisma.file.create({ data: {
        originalName, storedName, description, mimeType: uploaded.mimetype,
        sizeBytes: uploaded.size, sha256, ownerId: req.authUser!.id,
        sharedWithAllStudents: shareAll, defaultCanView: canView,
        defaultCanEdit: canEdit, defaultCanDownload: canDownload
      }});
      await prisma.filePermission.createMany({
        data: recipients.map(r => ({ fileId: file.id, userId: r.id, canView, canEdit, canDownload })),
        skipDuplicates: true
      });
      await prisma.fileVersion.create({ data: {
        fileId: file.id, version: "1.0", storedName, sha256,
        sizeBytes: uploaded.size, action: "FILE_UPLOADED", description: "Әкімші файлды жүктеді.",
        ipAddress: getRequestIp(req), userId: req.authUser!.id
      }});
      await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: "ADMIN", fileId: file.id, fileName: file.originalName, action: "FILE_UPLOADED", description, newSha256: sha256 });
      for (const recipient of recipients) {
        await prisma.notification.create({ data: { recipientId: recipient.id, fileId: file.id, title: "Жаңа файл", message: `${req.authUser!.fullName} «${originalName}» файлын бөлісті.`, metadata: { ipAddress: getRequestIp(req) } } });
      }
      created.push(file);
    }
    res.status(201).json(created);
  } catch (error) { next(error); }
});

filesRouter.get("/", requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  if (user.role === "ADMIN") {
    const files = await prisma.file.findMany({ include: { owner: { select: { id: true, fullName: true, email: true } }, permissions: { include: { user: { select: { id: true, fullName: true, email: true } } } } }, orderBy: { createdAt: "desc" } });
    return res.json(files);
  }
  const permissions = await prisma.filePermission.findMany({
    where: { userId: user.id, suspended: false, canView: true },
    include: { file: { include: { owner: { select: { id: true, fullName: true, email: true } } } } },
    orderBy: { file: { createdAt: "desc" } }
  });
  res.json(permissions.map(p => ({ ...p.file, permissions: p })));
});

filesRouter.get("/:id", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) }, include: { permissions: { where: req.authUser!.role === "ADMIN" ? undefined : { userId: req.authUser!.id } }, versions: { include: { user: { select: { id: true, fullName: true, email: true } } }, orderBy: { createdAt: "asc" } } } });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });
  if (!(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "view"))) {
    await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "UNAUTHORIZED_ACCESS", description: "Файлды көруге рұқсат жоқ.", result: "DENIED" });
    return res.status(403).json({ message: "Бұл файлға көруге рұқсатыңыз жоқ." });
  }
  await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_OPENED", description: "Файл ашылды.", oldSha256: file.sha256, newSha256: file.sha256 });
  res.json(file);
});

filesRouter.get("/:id/preview", requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
    if (!file) return res.status(404).json({ message: "Файл табылмады." });
    if (!(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "view"))) {
      await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_PREVIEW_DENIED", description: "Файлды алдын ала қарауға рұқсат жоқ.", result: "DENIED" });
      return res.status(403).json({ message: "Бұл файлды көруге рұқсатыңыз жоқ." });
    }

    const buffer = await fs.readFile(path.join(uploadDir, safeStoredName(file.storedName)));
    const actualSha256 = sha256Buffer(buffer);
    const integrity = actualSha256 === file.sha256 ? "GREEN" : "RED";
    await writeAudit({
      req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email,
      role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_PREVIEWED",
      description: integrity === "GREEN" ? "Файл браузерде алдын ала қаралды." : "Алдын ала қарау кезінде SHA-256 сәйкессіздігі анықталды.",
      oldSha256: file.sha256, newSha256: actualSha256, result: integrity === "GREEN" ? "SUCCESS" : "FAILED"
    });

    const extension = path.extname(file.originalName).toLowerCase();
    const contentType = extension === ".docx"
      ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : extension === ".pdf" ? "application/pdf"
      : extension === ".png" ? "image/png"
      : [".jpg", ".jpeg"].includes(extension) ? "image/jpeg"
      : extension === ".txt" ? "text/plain; charset=utf-8"
      : "application/octet-stream";
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-FileGuard-Integrity", integrity);
    res.setHeader("X-FileGuard-SHA256", actualSha256);
    return res.send(buffer);
  } catch (error) {
    return next(error);
  }
});

filesRouter.get("/:id/download", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });
  if (!(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "download"))) return res.status(403).json({ message: "Жүктеп алуға рұқсат жоқ." });
  await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_DOWNLOADED", description: "Файл жүктеп алынды." });
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  res.download(path.join(uploadDir, safeStoredName(file.storedName)), file.originalName);
});

filesRouter.post("/:id/lock", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });
  if (!(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "edit"))) return res.status(403).json({ message: "Өңдеуге рұқсат жоқ." });
  const existing = await prisma.documentLock.findUnique({ where: { fileId: file.id }, include: { user: true } });
  if (existing && existing.expiresAt > new Date() && existing.userId !== req.authUser!.id) {
    return res.status(409).json({ message: "Файл басқа пайдаланушымен өңделуде.", lockedBy: existing.user.fullName });
  }
  const token = randomUUID();
  await prisma.documentLock.upsert({
    where: { fileId: file.id },
    update: { userId: req.authUser!.id, token, ipAddress: getRequestIp(req), acquiredAt: new Date(), expiresAt: new Date(Date.now() + 30 * 60 * 1000) },
    create: { fileId: file.id, userId: req.authUser!.id, token, ipAddress: getRequestIp(req), expiresAt: new Date(Date.now() + 30 * 60 * 1000) }
  });
  await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_EDIT_STARTED", description: "Файлды өңдеу басталды." });
  res.json({ token, expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
});

filesRouter.delete("/:id/lock", requireAuth, async (req: AuthRequest, res) => {
  const token = String(req.body?.token || "");
  const lock = await prisma.documentLock.findUnique({ where: { token } });
  if (!lock || lock.userId !== req.authUser!.id) return res.status(403).json({ message: "Құлыпты босату рұқсаты жоқ." });
  await prisma.documentLock.delete({ where: { id: lock.id } });
  res.json({ message: "Құлып босатылды." });
});

filesRouter.post("/:id/lock/refresh", requireAuth, async (req: AuthRequest, res) => {
  const token = z.string().parse(req.body?.token);
  const lock = await prisma.documentLock.findUnique({ where: { fileId: String(req.params.id) } });
  if (!lock || lock.userId !== req.authUser!.id || lock.token !== token) {
    return res.status(403).json({ message: "Өңдеу құлпы сізге тиесілі емес." });
  }
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  await prisma.documentLock.update({ where: { id: lock.id }, data: { expiresAt } });
  return res.json({ expiresAt });
});

filesRouter.post("/:id/save", requireAuth, async (req: AuthRequest, res, next) => {
  try {
    const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
    if (!file) return res.status(404).json({ message: "Файл табылмады." });
    if (!(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "edit"))) return res.status(403).json({ message: "Өңдеуге рұқсат жоқ." });
    const lock = await prisma.documentLock.findUnique({ where: { fileId: file.id } });
    if (!lock || lock.userId !== req.authUser!.id || lock.expiresAt < new Date()) return res.status(409).json({ message: "Өңдеу құлпы жарамсыз немесе аяқталды." });
    const data = z.object({ content: z.string().max(5_000_000), token: z.string(), description: z.string().max(500).optional() }).parse(req.body);
    if (lock.token !== data.token) return res.status(409).json({ message: "Нұсқа токені сәйкес келмейді. Файл өзгерістері сақталмады." });
    const oldBuffer = await fs.readFile(path.join(uploadDir, safeStoredName(file.storedName)));
    if (sha256Buffer(oldBuffer) !== file.sha256) {
      return res.status(409).json({ message: "Файлдың сақталған хэші сәйкес емес. Қауіпсіздік үшін сақтау тоқтатылды." });
    }
    const buffer = Buffer.from(data.content, "utf8");
    const oldSha256 = file.sha256;
    const newSha256 = sha256Buffer(buffer);
    if (newSha256 === oldSha256) return res.status(200).json({ message: "Файлда өзгеріс жоқ.", sha256: newSha256 });
    const changeDescription = await describeFileChanges(file.originalName, oldBuffer, buffer);
    const storedName = await saveStoredBuffer(file.originalName, buffer);
    await prisma.$transaction([
      prisma.file.update({ where: { id: file.id }, data: { storedName, sha256: newSha256, sizeBytes: buffer.length } }),
      prisma.fileVersion.create({ data: {
        fileId: file.id, version: await nextVersion(file.id), storedName, sha256: newSha256,
        previousSha256: oldSha256, sizeBytes: buffer.length, action: "FILE_SAVED",
        description: changeDescription, ipAddress: lock.ipAddress ?? getRequestIp(req), userId: req.authUser!.id
      }})
    ]);
    await writeAudit({
      req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email,
      role: req.authUser!.role, fileId: file.id, fileName: file.originalName, action: "FILE_SAVED",
      description: changeDescription, oldSha256, newSha256, ipAddress: lock.ipAddress
    });
    await notifyAdminsOfFileChange({
      req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email,
      fileId: file.id, fileName: file.originalName, action: "FILE_SAVED", changeDescription,
      oldSha256, newSha256, ipAddress: lock.ipAddress ?? getRequestIp(req)
    });
    res.json({ message: "Жаңа нұсқа сақталды.", sha256: newSha256, integrity: "GREEN", changeDescription });
  } catch (error) { next(error); }
});

filesRouter.post("/:id/restore/:versionId", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  const version = await prisma.fileVersion.findUnique({ where: { id: String(req.params.versionId) } });
  if (!file || !version || version.fileId !== file.id) return res.status(404).json({ message: "Файл немесе нұсқа табылмады." });
  const oldSha256 = file.sha256;
  const buffer = await fs.readFile(path.join(uploadDir, safeStoredName(version.storedName)));
  const storedName = await saveStoredBuffer(file.originalName, buffer);
  const sha256 = sha256Buffer(buffer);
  await prisma.$transaction([
    prisma.file.update({ where: { id: file.id }, data: { storedName, sha256, sizeBytes: buffer.length } }),
    prisma.fileVersion.create({ data: { fileId: file.id, version: await nextVersion(file.id), storedName, sha256, previousSha256: oldSha256, sizeBytes: buffer.length, action: "VERSION_RESTORED", description: `Бұрынғы нұсқа қалпына келтірілді: ${version.version}`, ipAddress: getRequestIp(req), userId: req.authUser!.id } })
  ]);
  await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: "ADMIN", fileId: file.id, fileName: file.originalName, action: "VERSION_RESTORED", description: `Нұсқа қалпына келтірілді: ${version.version}`, oldSha256, newSha256: sha256 });
  res.json({ message: "Нұсқа қалпына келтірілді.", sha256 });
});

filesRouter.post("/:id/permissions", requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file) return res.status(404).json({ message: "Файл табылмады." });
  const data = z.object({ userId: z.string(), canView: z.boolean(), canEdit: z.boolean(), canDownload: z.boolean(), suspended: z.boolean().optional() }).parse(req.body);
  await prisma.filePermission.upsert({
    where: { fileId_userId: { fileId: file.id, userId: data.userId } },
    update: { canView: data.canView, canEdit: data.canEdit, canDownload: data.canDownload, suspended: data.suspended ?? false },
    create: { fileId: file.id, userId: data.userId, canView: data.canView, canEdit: data.canEdit, canDownload: data.canDownload, suspended: data.suspended ?? false }
  });
  await writeAudit({ req, userId: req.authUser!.id, fullName: req.authUser!.fullName, email: req.authUser!.email, role: "ADMIN", fileId: file.id, fileName: file.originalName, action: "PERMISSIONS_CHANGED", description: JSON.stringify(data) });
  res.json({ message: "Рұқсаттар жаңартылды." });
});

filesRouter.get("/:id/diff/:versionIdA/:versionIdB", requireAuth, async (req: AuthRequest, res) => {
  const file = await prisma.file.findUnique({ where: { id: String(req.params.id) } });
  if (!file || !(await hasPermission(req.authUser!.id, req.authUser!.role, file.id, "view"))) return res.status(403).json({ message: "Салыстыруға рұқсат жоқ." });
  const [a, b] = await Promise.all([
    prisma.fileVersion.findUnique({ where: { id: String(req.params.versionIdA) } }),
    prisma.fileVersion.findUnique({ where: { id: String(req.params.versionIdB) } })
  ]);
  if (!a || !b || a.fileId !== file.id || b.fileId !== file.id) return res.status(404).json({ message: "Нұсқа табылмады." });
  const [bufferA, bufferB] = await Promise.all([
    fs.readFile(path.join(uploadDir, safeStoredName(a.storedName))),
    fs.readFile(path.join(uploadDir, safeStoredName(b.storedName)))
  ]);
  if (/\.(docx|xlsx|xls|txt)$/i.test(file.originalName)) {
    return res.json({ changeDescription: await describeFileChanges(file.originalName, bufferA, bufferB) });
  }
  res.json(diffWords(bufferA.toString("utf8"), bufferB.toString("utf8")));
});
