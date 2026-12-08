import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const register = mode === "register";
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      await api(`/api/auth/${register ? "register" : "login"}`, { method: "POST", body: JSON.stringify(body) });
      await refresh();
      navigate("/dashboard");
    } catch (e) { setError(e instanceof Error ? e.message : "Қате орын алды."); }
    finally { setBusy(false); }
  };
  return (
    <div className="grid min-h-screen place-items-center bg-gradient-to-br from-slate-50 to-blue-50 px-4">
      <motion.div initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-7 shadow-xl">
        <div className="mb-7 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-navy text-white"><ShieldCheck/></span><div><h1 className="text-2xl font-bold text-navy">FileGuard</h1><p className="text-sm text-slate-500">Файл тұтастығын қорғау жүйесі</p></div></div>
        <h2 className="mb-5 text-xl font-bold text-slate-800">{register ? "Аккаунт тіркеу" : "Жүйеге кіру"}</h2>
        {error && <div className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        <form onSubmit={submit} className="space-y-4">
          {register && <label className="field">Толық аты-жөні<input name="fullName" required minLength={2} placeholder="Аты-жөні" /></label>}
          <label className="field">Gmail<input name="email" type="email" required placeholder="name@gmail.com"/></label>
          <label className="field">Құпиясөз<div className="relative"><input name="password" type={show ? "text":"password"} required minLength={register ? 8 : 1} placeholder="••••••••"/><button type="button" onClick={()=>setShow(!show)} className="absolute right-3 top-3 text-slate-400">{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
          {register && <><label className="field">Құпиясөзді қайталау<input name="confirmPassword" type="password" required/></label><label className="field">Әкімші коды <span className="text-slate-400">(міндетті емес)</span><input name="adminCode" type="password" /></label></>}
          <button disabled={busy} className="primary w-full">{busy ? "Күте тұрыңыз..." : register ? "Тіркелу" : "Кіру"}</button>
        </form>
        <p className="mt-5 text-center text-sm text-slate-500">{register ? "Аккаунт бар ма?" : "Аккаунт жоқ па?"} <Link className="font-semibold text-blue-700" to={register ? "/login" : "/register"}>{register ? "Кіру" : "Тіркелу"}</Link></p>
      </motion.div>
    </div>
  );
}
