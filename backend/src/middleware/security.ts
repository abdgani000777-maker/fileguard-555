import type { Request, Response, NextFunction } from "express";

export function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  const origin = req.get("origin");
  const allowed = process.env.CORS_ORIGIN || "http://localhost:5173";
  if (origin && origin !== allowed) return res.status(403).json({ message: "Сұраныс жарамды көзден келмеді." });
  return next();
}
