import { useEffect, useState } from "react";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";

type ProfileData = {
  createdAt: string;
  lastLoginAt: string | null;
  lastIpAddress: string | null;
  loginIpHistory: { ipAddress: string | null; openedAt: string }[];
};

export default function Profile() {
  const { user } = useAuth();
  const [detail, setDetail] = useState<ProfileData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<ProfileData>("/api/auth/me").then(setDetail).catch(e => setError(e.message));
  }, []);

  return (
    <div>
      <h1 className="page-title">Менің профилім</h1>
      {error && <div className="error mt-4">{error}</div>}
      <div className="card mt-6 max-w-3xl">
        <dl className="grid gap-5 sm:grid-cols-2">
          <div><dt className="text-xs text-slate-500">Аты-жөні</dt><dd className="mt-1 font-semibold text-navy">{user?.fullName}</dd></div>
          <div><dt className="text-xs text-slate-500">Gmail</dt><dd className="mt-1 font-semibold text-navy">{user?.email}</dd></div>
          <div><dt className="text-xs text-slate-500">User ID</dt><dd className="mt-1 break-all text-sm">{user?.id}</dd></div>
          <div><dt className="text-xs text-slate-500">Рөл</dt><dd className="mt-1 font-semibold">{user?.role}</dd></div>
          <div><dt className="text-xs text-slate-500">Тіркелген күні</dt><dd>{detail?.createdAt ? new Date(detail.createdAt).toLocaleString("kk-KZ") : "—"}</dd></div>
          <div><dt className="text-xs text-slate-500">Соңғы кіру</dt><dd>{detail?.lastLoginAt ? new Date(detail.lastLoginAt).toLocaleString("kk-KZ") : "—"}</dd></div>
          <div><dt className="text-xs text-slate-500">Соңғы кірудегі IP мекенжайы</dt><dd className="mt-1 font-mono">{detail?.lastIpAddress || "IP анықталмады"}</dd></div>
        </dl>
      </div>
      <section className="card mt-5 max-w-3xl">
        <h2 className="font-semibold text-navy">Кіру IP тарихы</h2>
        <p className="mt-1 text-xs text-slate-500">IP — желілік мекенжай; ол адамның нақты орналасқан жерін дәлелдемейді.</p>
        <div className="mt-4 space-y-3">
          {detail?.loginIpHistory.map((session, index) => (
            <div key={`${session.openedAt}-${index}`} className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-3 text-sm">
              <span className="font-mono text-slate-700">{session.ipAddress || "IP анықталмады"}</span>
              <time className="text-slate-500">{new Date(session.openedAt).toLocaleString("kk-KZ")}</time>
            </div>
          ))}
          {detail && detail.loginIpHistory.length === 0 && <p className="text-sm text-slate-500">Кіру тарихы жоқ.</p>}
        </div>
      </section>
    </div>
  );
}
