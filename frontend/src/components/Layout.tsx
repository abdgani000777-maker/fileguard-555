import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Bell, FileText, LayoutDashboard, LogOut, ShieldCheck, Users, History, UserRound, ClipboardList, Download } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { api } from "../services/api";

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    api<any[]>("/api/notifications").then(items => setUnread(items.filter(i => !i.read).length)).catch(() => {});
    if (user?.role === "ADMIN") {
      const socket = io(window.location.origin.replace(":5173", ":4000"), { withCredentials: true });
      socket.on("notification:new", () => setUnread(v => v + 1));
      return () => { socket.disconnect(); };
    }
  }, [user?.role]);
  const adminItems = [
    ["/dashboard", "Dashboard", LayoutDashboard], ["/files", "Барлық файлдар", FileText],
    ["/users", "Студенттер", Users], ["/integrity", "Тұтастық бақылау", ShieldCheck],
    ["/history", "Өзгертілген файлдар", History], ["/audit", "Әрекеттер журналы", ClipboardList],
    ["/notifications", "Хабарламалар", Bell], ["/reports", "Excel есептері", Download]
  ] as const;
  const studentItems = [
    ["/dashboard", "Басты бет", LayoutDashboard], ["/files", "Маған жіберілген файлдар", FileText],
    ["/history", "Файлдар тарихы", History], ["/notifications", "Хабарламалар", Bell], ["/profile", "Менің профилім", UserRound]
  ] as const;
  const items = user?.role === "ADMIN" ? adminItems : studentItems;
  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="border-r border-slate-200 bg-white px-4 py-5 lg:min-h-screen">
        <button className="mb-8 flex items-center gap-3 px-2" onClick={() => navigate("/dashboard")}>
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-navy text-white"><ShieldCheck size={22}/></span>
          <span className="text-xl font-bold text-navy">FileGuard</span>
        </button>
        <nav className="space-y-1">{items.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} className={({isActive}) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${isActive ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"}`}>
            <Icon size={18}/><span>{label}</span>{to === "/notifications" && unread > 0 && <b className="ml-auto rounded-full bg-red-500 px-2 py-0.5 text-xs text-white">{unread}</b>}
          </NavLink>
        ))}</nav>
        <div className="mt-6 border-t pt-5">
          <p className="px-3 text-sm font-semibold text-navy">{user?.fullName}</p>
          <p className="px-3 text-xs text-slate-500">{user?.email}</p>
          <button onClick={async () => { await logout(); navigate("/login"); }} className="mt-4 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-red-600 hover:bg-red-50"><LogOut size={18}/>Шығу</button>
        </div>
      </aside>
      <main className="p-5 lg:p-8"><Outlet /></main>
    </div>
  );
}
