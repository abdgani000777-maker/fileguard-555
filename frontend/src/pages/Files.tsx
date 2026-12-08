import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Download, Pencil, Plus, Upload } from "lucide-react";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import type { FileItem } from "../types";

export default function Files() {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [show, setShow] = useState(false);
  const [shareAll, setShareAll] = useState(true);
  const [error, setError] = useState("");
  const { user } = useAuth();
  const navigate = useNavigate();
  const load = () => api<FileItem[]>("/api/files").then(setFiles).catch(e=>setError(e.message));
  useEffect(() => { load(); if(user?.role==="ADMIN") api<any[]>("/api/users").then(setUsers).catch(()=>{}); }, [user?.role]);
  const upload = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    const form = e.currentTarget;
    const fd = new FormData(form);
    const shareAllOption = form.elements.namedItem("shareAll") as HTMLInputElement;
    const selected = [...(form.elements.namedItem("recipientIds") as HTMLSelectElement).selectedOptions].map(o=>o.value);
    if (!shareAllOption.checked && selected.length === 0) {
      setError("Студент таңдаңыз немесе барлық студентке тарату белгісін қосыңыз.");
      return;
    }
    fd.delete("recipientIds"); fd.append("recipientIds", JSON.stringify(selected));
    fd.delete("shareAll"); fd.append("shareAll", String(shareAllOption.checked));
    try { const r = await fetch("/api/files/upload",{method:"POST",credentials:"include",body:fd}); const d=await r.json(); if(!r.ok)throw new Error(d.message); setShow(false); form.reset(); load(); } catch(e:any){setError(e.message);}
  };
  return <div><div className="flex items-center justify-between"><div><h1 className="page-title">Файлдар</h1><p className="page-subtitle">Файлдар шынайы дерекқордан алынған</p></div>{user?.role==="ADMIN"&&<button className="primary" onClick={()=>{setShareAll(true);setShow(true)}}><Plus size={18}/> Файл жүктеу</button>}</div>
    {error&&<div className="error">{error}</div>}
    {show&&<div className="modal" onMouseDown={e=>{if(e.target===e.currentTarget)setShow(false)}}><form onSubmit={upload} className="card w-full max-w-xl"><h2 className="mb-5 text-xl font-bold text-navy">Файлды жүктеу</h2>
      <label className="field">Файлдар<input type="file" name="files" multiple required accept=".docx,.xlsx,.xls,.pdf,.txt,.png,.jpg,.jpeg,.zip"/></label>
      <label className="field">Сипаттамa<input name="description" maxLength={1000}/></label>
      <label className="flex items-center gap-2 rounded-xl bg-blue-50 p-3 text-sm font-medium text-blue-900"><input type="checkbox" name="shareAll" value="true" checked={shareAll} onChange={event=>setShareAll(event.target.checked)}/>Барлық студентке тарату, қазір және кейін тіркелетіндерге де</label>
      <label className="field">Нақты студенттер <span className="text-slate-400">(жалпы тарату өшірулі болса таңдаңыз)</span><select name="recipientIds" multiple disabled={shareAll} required={!shareAll} className="h-28 disabled:bg-slate-100">{users.map(u=><option key={u.id} value={u.id}>{u.fullName} — {u.email}</option>)}</select></label>
      <div className="grid grid-cols-3 gap-3 text-sm"><label><input type="checkbox" name="canView" value="true" defaultChecked/> Көру</label><label><input type="checkbox" name="canEdit" value="true" defaultChecked/> Өңдеу</label><label><input type="checkbox" name="canDownload" value="true"/> Жүктеп алу</label></div>
      <div className="mt-6 flex justify-end gap-3"><button type="button" className="secondary" onClick={()=>setShow(false)}>Болдырмау</button><button className="primary"><Upload size={18}/>Жүктеу</button></div>
    </form></div>}
    <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{files.map(f=><div key={f.id} className="card"><div className="flex justify-between"><span className="rounded-lg bg-blue-50 px-2 py-1 text-xs font-bold text-blue-700">{f.originalName.split(".").pop()?.toUpperCase()}</span><span className="text-xs text-slate-400">{(f.sizeBytes/1024).toFixed(1)} КБ</span></div><h3 className="mt-4 font-bold text-navy break-all">{f.originalName}</h3><p className="mt-2 line-clamp-2 text-sm text-slate-500">{f.description||"Сипаттамасы жоқ"}</p>{user?.role==="ADMIN"&&f.sharedWithAllStudents&&<span className="mt-3 inline-block rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">Барлық студентке таратылған</span>}
      <div className="mt-5 flex gap-2"><button className="secondary flex-1" onClick={()=>navigate(`/files/${f.id}/edit`)}><Pencil size={16}/>Ашу</button>{(user?.role==="ADMIN"||(Array.isArray(f.permissions)?f.permissions.some(p=>p.canDownload&&!p.suspended):f.permissions?.canDownload&&!f.permissions.suspended))&&<a className="secondary flex-1 text-center" href={`/api/files/${f.id}/download`}><Download size={16}/>Жүктеу</a>}</div>
    </div>)}</div>
  </div>;
}
