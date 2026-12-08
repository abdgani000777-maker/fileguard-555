import { Navigate, Route, Routes } from "react-router-dom";
import type { ReactElement } from "react";
import { AuthProvider, useAuth } from "./context/AuthContext";
import Layout from "./components/Layout";
import AuthPage from "./pages/AuthPage";
import Dashboard from "./pages/Dashboard";
import Files from "./pages/Files";
import Editor from "./pages/Editor";
import Notifications from "./pages/Notifications";
import Profile from "./pages/Profile";
import Audit from "./pages/Audit";
import Users from "./pages/Users";
import Reports from "./pages/Reports";
import History from "./pages/History";

function Protected({ children }: { children: ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid min-h-screen place-items-center text-slate-500">Жүктелуде...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function ProtectedApp() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/dashboard" /> : <AuthPage mode="login"/>}/>
      <Route path="/register" element={user ? <Navigate to="/dashboard" /> : <AuthPage mode="register"/>}/>
      <Route element={<Protected><Layout /></Protected>}>
        <Route path="/" element={<Navigate to="/dashboard" replace/>}/>
        <Route path="/dashboard" element={<Dashboard/>}/>
        <Route path="/files" element={<Files/>}/>
        <Route path="/files/:id/edit" element={<Editor/>}/>
        <Route path="/notifications" element={<Notifications/>}/>
        <Route path="/profile" element={<Profile/>}/>
        <Route path="/audit" element={<Audit/>}/>
        <Route path="/users" element={<Users/>}/>
        <Route path="/reports" element={<Reports/>}/>
        <Route path="/history" element={<History/>}/>
        <Route path="/integrity" element={<History integrity/>}/>
      </Route>
      <Route path="*" element={<Navigate to="/dashboard"/>}/>
    </Routes>
  );
}

export default function App() {
  return <AuthProvider><ProtectedApp /></AuthProvider>;
}
