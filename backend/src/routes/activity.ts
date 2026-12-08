import { Router } from "express";
import { prisma } from "../prisma.js";
import { requireAuth, requireAdmin, type AuthRequest } from "../middleware/auth.js";

export const activityRouter = Router();
activityRouter.use(requireAuth, requireAdmin);

activityRouter.get("/audit", async (req, res) => {
  const where: any = {};
  if (req.query.userId) where.userId = String(req.query.userId);
  if (req.query.fileId) where.fileId = String(req.query.fileId);
  if (req.query.from || req.query.to) {
    where.createdAt = {};
    if (req.query.from) where.createdAt.gte = new Date(String(req.query.from));
    if (req.query.to) where.createdAt.lte = new Date(`${String(req.query.to)}T23:59:59.999Z`);
  }
  const logs = await prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, take: 1000 });
  res.json(logs);
});

activityRouter.get("/notifications", async (req: AuthRequest, res) => {
  const notifications = await prisma.notification.findMany({ where: { recipientId: req.authUser!.id }, include: { file: { select: { id: true, originalName: true } } }, orderBy: { createdAt: "desc" } });
  res.json(notifications);
});

activityRouter.post("/notifications/:id/read", async (req: AuthRequest, res) => {
  const notification = await prisma.notification.findUnique({ where: { id: String(req.params.id) } });
  if (!notification || notification.recipientId !== req.authUser!.id) return res.status(404).json({ message: "Хабарлама табылмады." });
  await prisma.notification.update({ where: { id: notification.id }, data: { read: true } });
  res.json({ message: "Хабарлама оқылды деп белгіленді." });
});
