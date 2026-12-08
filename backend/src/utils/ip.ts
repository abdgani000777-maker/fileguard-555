import type { Request } from "express";

export function getRequestIp(req: Request): string {
  const value = req.ip || req.socket.remoteAddress || "";
  return value.replace(/^::ffff:/, "");
}
