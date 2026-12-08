import { useEffect, useState } from "react";
import { Users, FileText, PencilLine, Bell, ShieldAlert, Activity } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    if (user?.role === "ADMIN") api("/api/admin/dashboard").then(setData).catch(() => setData(null));
  }, [user?.role]);
  if (user?.role === "STUDENT") return (
    <div><h1 className="page-title">Сәлеметсіз бе, {user.fullName}</h1><p className="page-subtitle">{user.email}</p>
      <div className="card mt-6"><Activity className="mb-3 text-blue-600"/><h2 className="font-bold text-navy">Жеке жұмыс кеңістігі</h2><p className="mt-2 text-sm text-slate-500">Әкімші бөліскен файлдар «Маған жіберілген файлдар» бөлімінде.</p></div>
    </div>
  );
  const cards = data ? [
    ["Тіркелген студенттер", data.studentCount, Users], ["Жүктелген файлдар", data.fileCount, FileText],
    ["Бүгін өзгертілген", data.changedToday, PencilLine], ["Оқылмаған хабарламалар", data.unread, Bell],
    ["Күмәнді әрекеттер", data.suspicious, ShieldAlert], ["Белсенді сессиялар", data.activeSessions, Activity]
  ] : [];
  return <div><h1 className="page-title">Әкімші панелі</h1><p className="page-subtitle">Жүйе күйі дерекқордан нақты есептеледі</p>
    <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{cards.map(([label, value, Icon]: any) => <div key={label} className="card"><Icon className="mb-4 text-blue-600"/><p className="text-3xl font-bold text-navy">{value}</p><p className="mt-1 text-sm text-slate-500">{label}</p></div>)}</div>
    {data && <div className="card mt-6"><h2 className="mb-4 font-bold text-navy">Live Activity</h2><div className="overflow-x-auto"><table><thead><tr><th>Пайдаланушы</th><th>Файл</th><th>Әрекет</th><th>IP</th><th>Уақыт</th><th>Статус</th></tr></thead><tbody>{data.recentLogs.map((log:any)=><tr key={log.id}><td>{log.fullName}</td><td>{log.fileName || "—"}</td><td>{log.action}</td><td>{log.ipAddress || "—"}</td><td>{new Date(log.createdAt).toLocaleString("kk-KZ")}</td><td>{log.result}</td></tr>)}</tbody></table></div></div>}
  </div>;
}
