import type { Server as HttpServer } from "http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";

let socketServer: Server | null = null;

export function createSocketServer(httpServer: HttpServer) {
  const io = new Server(httpServer, {
    cors: { origin: process.env.CORS_ORIGIN || "http://localhost:5173", credentials: true }
  });

  io.use((socket, next) => {
    const cookie = socket.handshake.headers.cookie || "";
    const token = cookie.split(";").map(v => v.trim()).find(v => v.startsWith("token="))?.slice(6);
    if (!token) return next(new Error("Авторизация қажет."));
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET!, { issuer: "fileguard" }) as { role: "ADMIN" | "STUDENT"; id: string };
      socket.data.user = payload;
      return next();
    } catch {
      return next(new Error("Сессия жарамсыз."));
    }
  });

  io.on("connection", socket => {
    if (socket.data.user.role === "ADMIN") socket.join("admins");
  });
  socketServer = io;
  return io;
}

export function emitAdminEvent(event: string, payload: unknown) {
  socketServer?.to("admins").emit(event, payload);
}
