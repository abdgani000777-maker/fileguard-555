import type { Request } from "express";
import { prisma } from "../prisma.js";
import { getRequestIp } from "./ip.js";
import { emitAdminEvent } from "../sockets.js";

type FileChangeNotification = {
  req: Request;
  userId: string;
  fullName: string;
  email: string;
  fileId: string;
  fileName: string;
  action: string;
  changeDescription: string;
  oldSha256: string;
  newSha256: string;
  ipAddress?: string;
};

export async function notifyAdminsOfFileChange(input: FileChangeNotification) {
  const ipAddress = input.ipAddress ?? getRequestIp(input.req);
  const createdAt = new Date();
  const metadata = {
    userId: input.userId,
    fullName: input.fullName,
    email: input.email,
    fileId: input.fileId,
    fileName: input.fileName,
    action: input.action,
    changeDescription: input.changeDescription,
    ipAddress,
    oldSha256: input.oldSha256,
    newSha256: input.newSha256,
    createdAt: createdAt.toISOString()
  };
  const message = [
    `${input.fullName} (${input.email}) файлды өзгертті.`,
    `Файл: ${input.fileName}`,
    `Өзгеріс: ${input.changeDescription}`,
    `IP мекенжайы: ${ipAddress}`,
    `Уақыты: ${createdAt.toLocaleString("kk-KZ")}`,
    `Ескі SHA-256: ${input.oldSha256}`,
    `Жаңа SHA-256: ${input.newSha256}`
  ].join("\n");
  const admins = await prisma.user.findMany({ where: { role: "ADMIN" }, select: { id: true } });
  const notifications = await Promise.all(admins.map(admin => prisma.notification.create({
    data: {
      recipientId: admin.id,
      fileId: input.fileId,
      title: "Файл өзгертілді",
      message,
      metadata
    }
  })));
  const event = { ...metadata, message, title: "Файл өзгертілді", notificationId: notifications[0]?.id };
  emitAdminEvent("notification:new", event);
  emitAdminEvent("file:saved", event);
}
