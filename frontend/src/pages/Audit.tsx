import { useEffect,useState } from "react";
import { api } from "../services/api";

export default function Audit(){
 const [logs,setLogs]=useState<any[]>([]);
 useEffect(()=>{api<any[]>("/api/activity/audit").then(setLogs).catch(()=>setLogs([]))},[]);
 return <div><h1 className="page-title">Әрекеттер журналы</h1><div className="card mt-5 overflow-x-auto"><table><thead><tr><th>Пайдаланушы</th><th>Gmail</th><th>Файл</th><th>Әрекет</th><th>IP</th><th>Нәтиже</th><th>Уақыт</th></tr></thead><tbody>{logs.map(l=><tr key={l.id}><td>{l.fullName}</td><td>{l.email}</td><td>{l.fileName||"—"}</td><td>{l.action}</td><td>{l.ipAddress||"—"}</td><td>{l.result}</td><td>{new Date(l.createdAt).toLocaleString("kk-KZ")}</td></tr>)}</tbody></table></div></div>
}
