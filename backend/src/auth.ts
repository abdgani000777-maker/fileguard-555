import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";

export interface AuthRequest extends Request {
  authUser?: { id: string; studentId?: string | null; role: "ADMIN" | "STUDENT"; fullName: string; email: string };
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ message: "Кіру қажет." });
  try {
    req.authUser = jwt.verify(token, process.env.JWT_SECRET!) as AuthRequest["authUser"];
    return next();
  } catch {
    return res.status(401).json({ message: "Сессияның мерзімі аяқталған." });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.authUser?.role !== "ADMIN") return res.status(403).json({ message: "Әкімші рұқсаты қажет." });
  next();
}
