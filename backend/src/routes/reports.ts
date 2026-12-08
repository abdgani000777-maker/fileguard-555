import { Router } from "express";
import ExcelJS from "exceljs";
import { prisma } from "../prisma.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";

export const reportsRouter = Router();
reportsRouter.use(requireAuth, requireAdmin);

reportsRouter.get("/excel", async (req, res, next) => {
  try {
    const where: any = {};
    if (req.query.userId) where.userId = String(req.query.userId);
    if (req.query.fileId) where.fileId = String(req.query.fileId);
    if (req.query.from || req.query.to) {
      where.createdAt = {};
      if (req.query.from) where.createdAt.gte = new Date(String(req.query.from));
      if (req.query.to) where.createdAt.lte = new Date(`${String(req.query.to)}T23:59:59.999Z`);
    }
    const logs = await prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" } });
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "FileGuard";
    const sheet = workbook.addWorksheet("Әрекеттер");
    sheet.columns = [
      { header: "№", key: "no", width: 8 }, { header: "Студент аты-жөні", key: "fullName", width: 24 },
      { header: "User ID", key: "userId", width: 38 }, { header: "Gmail", key: "email", width: 28 },
      { header: "Файл атауы", key: "fileName", width: 32 }, { header: "Файл түрі", key: "fileType", width: 16 },
      { header: "Әрекет", key: "action", width: 24 }, { header: "Өзгеріс сипаттамасы", key: "description", width: 40 },
      { header: "IP", key: "ip", width: 22 }, { header: "Ескі SHA-256", key: "oldSha", width: 68 },
      { header: "Жаңа SHA-256", key: "newSha", width: 68 }, { header: "Күні", key: "date", width: 22 },
      { header: "Нәтиже", key: "result", width: 16 }
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.autoFilter = "A1:M1";
    logs.forEach((log, i) => sheet.addRow({
      no: i + 1, fullName: log.fullName, userId: log.userId || "", email: log.email,
      fileName: log.fileName || "", fileType: log.fileName ? log.fileName.split(".").pop()?.toUpperCase() : "",
      action: log.action, description: log.description, ip: log.ipAddress || "",
      oldSha: log.oldSha256 || "", newSha: log.newSha256 || "", date: log.createdAt, result: log.result
    }));
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent("FileGuard_есебі.xlsx")}`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) { next(error); }
});
