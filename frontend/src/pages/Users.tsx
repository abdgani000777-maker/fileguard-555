import { useEffect,useState } from "react";
import { api } from "../services/api";
export default function Users(){
 const [users,setUsers]=useState<any[]>([]);
 useEffect(()=>{api<any[]>("/api/users").then(setUsers)},[]);
 return <div><h1 className="page-title">Студенттер</h1><div className="card mt-5 overflow-x-auto"><table><thead><tr><th>Аты-жөні</th><th>Gmail</th><th>User ID</th><th>Тіркелген күні</th><th>Соңғы кіру</th></tr></thead><tbody>{users.map(u=><tr key={u.id}><td>{u.fullName}</td><td>{u.email}</td><td className="break-all">{u.id}</td><td>{new Date(u.createdAt).toLocaleString("kk-KZ")}</td><td>{u.lastLoginAt?new Date(u.lastLoginAt).toLocaleString("kk-KZ"):"—"}</td></tr>)}</tbody></table></div></div>
}
