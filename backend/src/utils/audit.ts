import type { Response } from "express";
import type { AuditResult, Role } from "@prisma/client";
import { prisma } from "../prisma.js";
import { getRequestIp } from "./ip.js";

type AuditInput = {
  req: Parameters<typeof getRequestIp>[0];
  res?: Response;
  userId?: string | null;
  fullName: string;
  email: string;
  role: Role;
  fileId?: string | null;
  fileName?: string | null;
  action: string;
  description?: string;
  oldSha256?: string | null;
  newSha256?: string | null;
  ipAddress?: string | null;
  result?: AuditResult;
};

export async function writeAudit(input: AuditInput) {
  return prisma.auditLog.create({
    data: {
      userId: input.userId ?? null,
      fullName: input.fullName,
      email: input.email,
      role: input.role,
      fileId: input.fileId ?? null,
      fileName: input.fileName ?? null,
      action: input.action,
      description: input.description ?? "",
      oldSha256: input.oldSha256 ?? null,
      newSha256: input.newSha256 ?? null,
      ipAddress: input.ipAddress ?? getRequestIp(input.req),
      result: input.result ?? "SUCCESS"
    }
  });
}
