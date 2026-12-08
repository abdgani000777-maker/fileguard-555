import { Router } from "express";
import bcrypt from "bcrypt";
import { z } from "zod";
import { randomUUID } from "crypto";
import { prisma } from "../prisma.js";
import { signToken, requireAuth, type AuthRequest } from "../middleware/auth.js";
import { writeAudit } from "../utils/audit.js";

export const authRouter = Router();

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  maxAge: 8 * 60 * 60 * 1000,
  path: "/"
};

authRouter.post("/register", async (req, res, next) => {
  try {
    const data = z.object({
      fullName: z.string().trim().min(2).max(100),
      email: z.string().trim().email().regex(/^[^@\s]+@gmail\.com$/i).toLowerCase(),
      password: z.string().min(8).max(128),
      confirmPassword: z.string(),
      adminCode: z.string().optional()
    }).refine(v => v.password === v.confirmPassword, { message: "Құпиясөздер бірдей болуы керек." }).parse(req.body);

    if (await prisma.user.findUnique({ where: { email: data.email } })) {
      return res.status(409).json({ message: "Бұл Gmail бұрын тіркелген." });
    }
    const role = data.adminCode && data.adminCode === process.env.ADMIN_CODE ? "ADMIN" : "STUDENT";
    const passwordHash = await bcrypt.hash(data.password, 12);
    const user = await prisma.$transaction(async tx => {
      const createdUser = await tx.user.create({
        data: { fullName: data.fullName.normalize("NFC"), email: data.email, passwordHash, role }
      });
      if (createdUser.role === "STUDENT") {
        const sharedFiles = await tx.file.findMany({
          where: { sharedWithAllStudents: true, status: "ACTIVE" },
          select: { id: true, originalName: true, defaultCanView: true, defaultCanEdit: true, defaultCanDownload: true }
        });
        if (sharedFiles.length) {
          await tx.filePermission.createMany({
            data: sharedFiles.map(file => ({
              fileId: file.id,
              userId: createdUser.id,
              canView: file.defaultCanView,
              canEdit: file.defaultCanEdit,
              canDownload: file.defaultCanDownload
            }))
          });
          await tx.notification.createMany({
            data: sharedFiles.map(file => ({
              recipientId: createdUser.id,
              fileId: file.id,
              title: "Сізге файл бөлісілді",
              message: `«${file.originalName}» файлы сізге қолжетімді.`
            }))
          });
        }
      }
      return createdUser;
    });
    await writeAudit({ req, userId: user.id, fullName: user.fullName, email: user.email, role: user.role, action: "USER_REGISTERED", description: "Пайдаланушы жүйеде тіркелді." });
    return res.status(201).json({ message: "Тіркелу аяқталды.", user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role } });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/login", async (req, res, next) => {
  try {
    const data = z.object({ email: z.string().trim().email().toLowerCase(), password: z.string().min(1) }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: data.email } });
    if (!user || !(await bcrypt.compare(data.password, user.passwordHash))) {
      await writeAudit({ req, fullName: "Белгісіз пайдаланушы", email: data.email, role: "STUDENT", action: "LOGIN_FAILED", description: "Қате Gmail немесе құпиясөз.", result: "DENIED" });
      return res.status(401).json({ message: "Gmail немесе құпиясөз қате." });
    }
    const sessionId = randomUUID();
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } }),
      prisma.activeSession.create({ data: { id: sessionId, userId: user.id, ipAddress: req.ip, userAgent: req.get("user-agent") ?? null } })
    ]);
    await writeAudit({ req, userId: user.id, fullName: user.fullName, email: user.email, role: user.role, action: "USER_LOGIN", description: "Пайдаланушы жүйеге кірді." });
    const token = signToken({ id: user.id, fullName: user.fullName, email: user.email, role: user.role, sessionId });
    res.cookie("token", token, cookieOptions);
    return res.json({ user: { id: user.id, fullName: user.fullName, email: user.email, role: user.role, createdAt: user.createdAt, lastLoginAt: new Date() } });
  } catch (error) {
    next(error);
  }
});

authRouter.post("/logout", requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  await prisma.activeSession.updateMany({ where: { userId: user.id, closedAt: null }, data: { closedAt: new Date() } });
  await writeAudit({ req, userId: user.id, fullName: user.fullName, email: user.email, role: user.role, action: "USER_LOGOUT", description: "Пайдаланушы жүйеден шықты." });
  res.clearCookie("token", { path: "/" });
  return res.json({ message: "Жүйеден шықтыңыз." });
});

authRouter.get("/me", requireAuth, async (req: AuthRequest, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.authUser!.id },
    include: {
      _count: { select: { versions: true } },
      sessions: { orderBy: { openedAt: "desc" }, take: 10, select: { ipAddress: true, openedAt: true } }
    }
  });
  if (!user) return res.status(404).json({ message: "Пайдаланушы табылмады." });
  res.json({
    id: user.id, fullName: user.fullName, email: user.email, role: user.role,
    createdAt: user.createdAt, lastLoginAt: user.lastLoginAt,
    editedFileCount: user._count.versions,
    lastIpAddress: user.sessions[0]?.ipAddress ?? null,
    loginIpHistory: user.sessions
  });
});
