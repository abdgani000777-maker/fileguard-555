import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import type { Role } from "@prisma/client";

export type AuthUser = { id: string; fullName: string; email: string; role: Role };
export type AuthRequest = Request & { authUser?: AuthUser };

type JwtPayload = AuthUser & { sessionId: string };

export function signToken(user: AuthUser & { sessionId: string }) {
  return jwt.sign(user, process.env.JWT_SECRET!, { expiresIn: "8h", issuer: "fileguard" });
}

export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.token;
  if (!token) return res.status(401).json({ message: "Жүйеге кіру қажет." });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET!, { issuer: "fileguard" }) as JwtPayload;
    req.authUser = { id: payload.id, fullName: payload.fullName, email: payload.email, role: payload.role };
    return next();
  } catch {
    return res.status(401).json({ message: "Сессия мерзімі аяқталды. Қайта кіріңіз." });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.authUser?.role !== "ADMIN") {
    return res.status(403).json({ message: "Бұл әрекет тек әкімшіге рұқсат етілген." });
  }
  return next();
}

