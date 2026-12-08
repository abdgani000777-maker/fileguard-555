import { useEffect, useState } from "react";
import { io } from "socket.io-client";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";

export default function Notifications(){
 const [items,setItems]=useState<any[]>([]);
 const {user}=useAuth();
 const load=()=>api<any[]>("/api/notifications").then(setItems).catch(()=>setItems([]));
 useEffect(()=>{
  load();
  if(user?.role!=="ADMIN") return;
  const socket=io(window.location.origin.replace(":5173",":4000"),{withCredentials:true});
  socket.on("notification:new",load);
  return ()=>{socket.disconnect()};
 },[user?.role]);
 return <div><h1 className="page-title">Хабарламалар</h1><p className="page-subtitle">Нақты дерекқордан алынған хабарламалар</p><button className="secondary mt-4" onClick={()=>api("/api/notifications/read-all",{method:"POST"}).then(load)}>Барлығын оқылды деп белгілеу</button>
 <div className="mt-5 space-y-3">{items.map(n=><button key={n.id} onClick={()=>api(`/api/notifications/${n.id}/read`,{method:"POST"}).then(load)} className={`card block w-full whitespace-pre-line text-left ${n.read?"opacity-70":"border-blue-200"}`}><div className="flex justify-between"><b className="text-navy">{n.title}</b><span className="text-xs text-slate-400">{new Date(n.createdAt).toLocaleString("kk-KZ")}</span></div><p className="mt-2 text-sm text-slate-600">{n.message}</p></button>)}</div></div>
}
