import { Router } from "express";
import { prisma } from "../prisma.js";
import { requireAuth, requireAdmin, type AuthRequest } from "../middleware/auth.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/dashboard", async (_req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [studentCount, fileCount, changedToday, unread, suspicious, activeSessions, recentLogs] = await Promise.all([
    prisma.user.count({ where: { role: "STUDENT" } }),
    prisma.file.count(),
    prisma.file.count({ where: { updatedAt: { gte: today } } }),
    prisma.notification.count({ where: { read: false, recipient: { role: "ADMIN" } } }),
    prisma.auditLog.count({ where: { result: { in: ["DENIED", "FAILED"] } } }),
    prisma.activeSession.count({ where: { closedAt: null } }),
    prisma.auditLog.findMany({ include: { user: { select: { id: true, fullName: true, email: true } }, file: { select: { id: true, originalName: true } } }, orderBy: { createdAt: "desc" }, take: 30 })
  ]);
  res.json({ studentCount, fileCount, changedToday, unread, suspicious, activeSessions, recentLogs });
});

adminRouter.get("/users", async (_req, res) => {
  const users = await prisma.user.findMany({ select: { id: true, fullName: true, email: true, role: true, createdAt: true, lastLoginAt: true }, orderBy: { createdAt: "desc" } });
  res.json(users);
});
