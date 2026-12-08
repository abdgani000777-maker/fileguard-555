import { useEffect,useState } from "react";
import { api } from "../services/api";
export default function History({integrity=false}:{integrity?:boolean}){
 const [logs,setLogs]=useState<any[]>([]);
 useEffect(()=>{api<any[]>(`/api/activity/audit${integrity?"?":"?"}`).then(setLogs).catch(()=>setLogs([]))},[integrity]);
 return <div><h1 className="page-title">{integrity?"Файл тұтастығын бақылау":"Файлдар тарихы"}</h1><div className="card mt-5 overflow-x-auto"><table><thead><tr><th>Пайдаланушы</th><th>Файл</th><th>Әрекет</th><th>Ескі SHA</th><th>Жаңа SHA</th><th>Уақыт</th></tr></thead><tbody>{logs.filter(l=>l.action.includes("FILE")||l.action.includes("VERSION")).map(l=><tr key={l.id}><td>{l.fullName}</td><td>{l.fileName||"—"}</td><td>{l.action}</td><td className="hash">{l.oldSha256||"—"}</td><td className="hash">{l.newSha256||"—"}</td><td>{new Date(l.createdAt).toLocaleString("kk-KZ")}</td></tr>)}</tbody></table></div></div>
}
