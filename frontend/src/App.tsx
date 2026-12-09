import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { Activity, ArrowLeft, Bell, FileText, LayoutDashboard, LogOut, Save, ShieldCheck, Trash2, Users } from "lucide-react";
import { convertToHtml } from "mammoth";
import DOMPurify from "dompurify";
import { Document, HeadingLevel, Packer, Paragraph, TextRun } from "docx";
import * as XLSX from "xlsx";
import { PDFDocument } from "pdf-lib";

type User = { id: string; studentId?: string | null; fullName: string; email: string; role: "ADMIN" | "STUDENT" };
type FileItem = { id: string; originalName: string; description: string; sha256: string; status: string; mimeType: string; sizeBytes: number; updatedAt: string };
type Notification = {
  id: string; title: string; message: string; read: boolean; createdAt: string;
  fileId?: string | null;
  file?: { id: string; originalName: string } | null;
  metadata?: Record<string, string> | null;
};

function repairFileName(name: string): string {
  if (!/[ÐÑ]/.test(name)) return name;
  const bytes = Uint8Array.from(Array.from(name, character => character.charCodeAt(0)));
  const decoded = new TextDecoder().decode(bytes);
  return decoded.includes("�") ? name : decoded;
}

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`/api${path}`, { credentials: "include", headers: { "Content-Type": "application/json", ...options.headers }, ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "Қате орын алды.");
  if (path === "/files" && Array.isArray(data)) {
    return data.map(file => ({ ...file, originalName: repairFileName(file.originalName) }));
  }
  return data;
}

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [page, setPage] = useState("dashboard");
  const [files, setFiles] = useState<FileItem[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [stats, setStats] = useState<any>({});
  const [selected, setSelected] = useState<FileItem | null>(null);
  const [content, setContent] = useState("");
  const [docxLoadVersion, setDocxLoadVersion] = useState(0);
  const [saveMessage, setSaveMessage] = useState("");
  const docxEditor = useRef<HTMLDivElement>(null);
  const drawing = useRef(false);
  const imageCanvas = useRef<HTMLCanvasElement>(null);
  const [spreadsheet, setSpreadsheet] = useState<string[][]>([]);
  const [imageSrc, setImageSrc] = useState("");
  const [isDirty, setIsDirty] = useState(false);
  const previousPage = useRef("files");

  useEffect(() => {
    api("/auth/me").then(data => setUser(data.user)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    api("/files").then(setFiles).catch(console.error);
    api("/notifications").then(setNotifications).catch(console.error);
    if (user.role === "ADMIN") api("/admin/dashboard").then(setStats).catch(console.error);
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const socket = io({ withCredentials: true });
    socket.on("file-modified", () => {
      api("/notifications").then(setNotifications).catch(console.error);
      if (user.role === "ADMIN") api("/admin/dashboard").then(setStats).catch(console.error);
    });
    return () => { socket.disconnect(); };
  }, [user]);

  useEffect(() => {
    if (!selected || !docxEditor.current || !selected.originalName.toLowerCase().endsWith(".docx")) return;
    docxEditor.current.innerHTML = DOMPurify.sanitize(content);
  }, [selected?.id, docxLoadVersion]);

  useEffect(() => {
    if (!imageSrc || !imageCanvas.current) return;
    const canvas = imageCanvas.current;
    const context = canvas.getContext("2d");
    const image = new Image();
    image.onload = () => {
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      context?.drawImage(image, 0, 0);
    };
    image.src = imageSrc;
  }, [imageSrc]);

  async function submitAuth(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    try { setUser((await api(`/auth/${mode}`, { method: "POST", body: JSON.stringify(body) })).user); }
    catch (error) { alert((error as Error).message); }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => undefined);
    setUser(null);
  }

  async function openNotification(notification: Notification) {
    await api(`/notifications/${notification.id}/read`, { method: "POST" }).catch(console.error);
    setNotifications(current => current.map(item => item.id === notification.id ? { ...item, read: true } : item));
    setPage("activity");
  }

  async function markAllNotificationsRead() {
    await api("/notifications/read-all", { method: "POST" }).catch(console.error);
    setNotifications(current => current.map(item => ({ ...item, read: true })));
  }

  async function openFile(file: FileItem) {
    previousPage.current = page === "editor" ? "files" : page;
    setSelected(file);
    setPage("editor");
    setSaveMessage("");
    setIsDirty(false);
    setSpreadsheet([]);
    setImageSrc("");
    if (file.originalName.toLowerCase().endsWith(".docx")) {
      const response = await fetch(`/api/files/${file.id}/download`, { credentials: "include" });
      const converted = await convertToHtml({ arrayBuffer: await response.arrayBuffer() });
      setContent(DOMPurify.sanitize(converted.value));
      setDocxLoadVersion(version => version + 1);
    } else if (/\.(xlsx|xls)$/i.test(file.originalName)) {
      const response = await fetch(`/api/files/${file.id}/download`, { credentials: "include" });
      const workbook = XLSX.read(await response.arrayBuffer(), { type: "array" });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      setSpreadsheet(XLSX.utils.sheet_to_json<string[]>(firstSheet, { header: 1, defval: "" }));
    } else if (/\.pdf$/i.test(file.originalName)) {
      setContent("");
    } else if (/\.(png|jpe?g)$/i.test(file.originalName)) {
      const response = await fetch(`/api/files/${file.id}/download`, { credentials: "include" });
      setImageSrc(URL.createObjectURL(await response.blob()));
    } else if (file.mimeType.startsWith("text/")) {
      const response = await fetch(`/api/files/${file.id}/download`, { credentials: "include" });
      setContent(await response.text());
    } else setContent("");
  }

  async function saveFile() {
    if (!selected) return;
    try {
      if (selected.originalName.toLowerCase().endsWith(".docx")) {
        const parser = new DOMParser();
        const documentNode = parser.parseFromString(content, "text/html");
        const toRuns = (root: Node) => {
          const runs: TextRun[] = [];
          const visit = (node: Node, style = { bold: false, italics: false }) => {
            if (node.nodeType === Node.TEXT_NODE) {
              if (node.textContent) runs.push(new TextRun({ text: node.textContent, ...style }));
              return;
            }
            const tag = node instanceof HTMLElement ? node.tagName : "";
            const nextStyle = {
              bold: style.bold || tag === "B" || tag === "STRONG",
              italics: style.italics || tag === "I" || tag === "EM"
            };
            node.childNodes.forEach(child => visit(child, nextStyle));
          };
          visit(root);
          return runs.length ? runs : [new TextRun("")];
        };
        const blocks = Array.from(documentNode.body.querySelectorAll("p,h1,h2,h3,li,tr"));
        const paragraphs = blocks.map(block => {
          if (block.tagName === "TR") {
            return new Paragraph(block.textContent?.trim().replace(/\s+/g, " | ") || "");
          }
          const heading = block.tagName === "H1" ? HeadingLevel.HEADING_1
            : block.tagName === "H2" ? HeadingLevel.HEADING_2
              : block.tagName === "H3" ? HeadingLevel.HEADING_3
                : undefined;
          return new Paragraph({ children: toRuns(block), ...(heading ? { heading } : {}) });
        });
        if (paragraphs.length === 0) paragraphs.push(new Paragraph({ children: toRuns(documentNode.body) }));
        const blob = await Packer.toBlob(new Document({ sections: [{ children: paragraphs }] }));
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        await api(`/files/${selected.id}/save`, { method: "POST", body: JSON.stringify({ base64: btoa(binary), content }) });
      } else if (/\.(xlsx|xls)$/i.test(selected.originalName)) {
        const workbook = XLSX.utils.book_new();
        const sheet = XLSX.utils.aoa_to_sheet(spreadsheet);
        XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
        const bytes = XLSX.write(workbook, { bookType: selected.originalName.toLowerCase().endsWith(".xls") ? "biff8" : "xlsx", type: "base64" });
        await api(`/files/${selected.id}/save`, { method: "POST", body: JSON.stringify({ base64: bytes, content: JSON.stringify(spreadsheet) }) });
      } else if (/\.(png|jpe?g)$/i.test(selected.originalName)) {
        if (!imageCanvas.current) throw new Error("Сурет редакторы дайын емес.");
        const blob = await new Promise<Blob>((resolve, reject) => {
          imageCanvas.current!.toBlob(result => result ? resolve(result) : reject(new Error("Сурет сақталмады.")), selected.originalName.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg", 0.92);
        });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        await api(`/files/${selected.id}/save`, { method: "POST", body: JSON.stringify({ base64: btoa(binary), content: "IMAGE_EDITED" }) });
      } else if (/\.pdf$/i.test(selected.originalName)) {
        if (!content.trim()) throw new Error("PDF-ке қосылатын мәтінді енгізіңіз.");
        const response = await fetch(`/api/files/${selected.id}/download`, { credentials: "include" });
        const pdf = await PDFDocument.load(await response.arrayBuffer());
        const page = pdf.getPages()[0];
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d");
        if (!context) throw new Error("PDF мәтінін дайындау мүмкін болмады.");
        canvas.width = 1200;
        context.font = "24px sans-serif";
        const lines: string[] = [];
        let line = "";
        for (const word of content.trim().slice(0, 500).split(/\s+/)) {
          const next = line ? `${line} ${word}` : word;
          if (context.measureText(next).width > 1120 && line) {
            lines.push(line);
            line = word;
          } else line = next;
        }
        if (line) lines.push(line);
        canvas.height = Math.min(Math.max(lines.length, 1), 8) * 34 + 28;
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.font = "24px sans-serif";
        context.fillStyle = "#1a59bf";
        lines.slice(0, 8).forEach((text, index) => context.fillText(text, 16, 32 + index * 34));
        const stamp = await pdf.embedPng(canvas.toDataURL("image/png"));
        const width = page.getWidth() - 96;
        const height = width * stamp.height / stamp.width;
        page.drawImage(stamp, { x: 48, y: 48, width, height: Math.min(height, page.getHeight() / 3) });
        const bytes = await pdf.save();
        let binary = "";
        for (const byte of bytes) binary += String.fromCharCode(byte);
        await api(`/files/${selected.id}/save`, { method: "POST", body: JSON.stringify({ base64: btoa(binary), content }) });
      } else {
        await api(`/files/${selected.id}/save`, { method: "POST", body: JSON.stringify({ content }) });
      }

      setSaveMessage(`${selected.originalName} файлы сақталды`);
      setIsDirty(false);
      api("/files").then(setFiles).catch(console.error);
    } catch (error) { alert((error as Error).message); }
  }

  function formatDocx(command: string) {
    document.execCommand(command, false);
    if (docxEditor.current) {
      setContent(docxEditor.current.innerHTML);
      setIsDirty(true);
    }
  }

  function goBackToPreviousPage() {
    if (isDirty && !window.confirm("Сақталмаған өзгерістер бар. Шығып, оларды жоғалтқыңыз келе ме?")) return;
    setIsDirty(false);
    setPage(previousPage.current);
  }

  function drawOnImage(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const context = canvas.getContext("2d");
    if (!context) return;
    context.fillStyle = "#ff3f81";
    context.beginPath();
    context.arc((event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height, 8, 0, Math.PI * 2);
    context.fill();
    setIsDirty(true);
  }

  if (loading) return <div className="loading">Жүктелуде…</div>;
  if (!user) return (
    <main className="auth-shell">
      <section className="brand-panel"><div className="brand-mark"><ShieldCheck size={34} /></div><p>FILE INTEGRITY MONITORING SYSTEM</p><h1>FIM SECURITY</h1><span>Файл тұтастығын бақылау және қорғау платформасы</span></section>
      <section className="auth-card">
        <div className="auth-tabs"><button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Кіру</button><button className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>Тіркелу</button></div>
        <form onSubmit={submitAuth}>
          {mode === "register" && <label>Аты-жөні<input name="fullName" required /></label>}
          <label>Email<input name="email" type="email" required /></label>
          <label>Құпиясөз<input name="password" type="password" minLength={8} required /></label>
          <button className="primary" type="submit">{mode === "login" ? "Жүйеге кіру" : "Аккаунт жасау"}</button>
        </form>
      </section>
    </main>
  );

  return (
    <div className="app-shell">
      <aside>
        <div className="side-brand"><ShieldCheck /><b>FIM</b><span>SECURITY</span></div>
        <nav>
          <button className={page === "dashboard" ? "active" : ""} onClick={() => setPage("dashboard")}><LayoutDashboard />Басты бет</button>
          <button className={page === "files" ? "active" : ""} onClick={() => setPage("files")}><FileText />Файлдар</button>
          {user.role === "ADMIN" && <button className={page === "users" ? "active" : ""} onClick={() => setPage("users")}><Users />Студенттер</button>}
          <button className={page === "notifications" ? "active" : ""} onClick={() => setPage("notifications")}><Bell />Хабарламалар{notifications.some(n => !n.read) && <em>{notifications.filter(n => !n.read).length}</em>}</button>
          <button className={page === "activity" ? "active" : ""} onClick={() => setPage("activity")}><Activity />Тарих</button>
        </nav>
        <button className="logout" onClick={logout}><LogOut />Шығу</button>
      </aside>
      <main>
        <header><div><span>{user.role === "ADMIN" ? "Әкімші панелі" : "Студент панелі"}</span><h2>{page === "editor" ? selected?.originalName : "Мәліметтер"}</h2></div><div className="profile"><div>{user.fullName.slice(0, 1)}</div><b>{user.fullName}</b><small>{user.studentId || "ADMIN"}</small></div></header>
        {page === "dashboard" && <Dashboard user={user} stats={stats} files={files} onOpen={openFile} />}
        {page === "files" && <FilesPage files={files} onOpen={openFile} user={user} onChanged={() => api("/files").then(setFiles).catch(console.error)} />}
        {page === "editor" && <section className="editor-card">{selected ? <>
          {saveMessage && <div className="save-toast" role="status"><ShieldCheck />{saveMessage}</div>}
          <div className="editor-toolbar"><button className="back-button" onClick={goBackToPreviousPage}><ArrowLeft />Артқа</button><b>{selected.originalName}</b>{selected.originalName.toLowerCase().endsWith(".docx") && <div className="docx-tools"><button title="Қалың" onMouseDown={event => event.preventDefault()} onClick={() => formatDocx("bold")}><strong>B</strong></button><button title="Көлбеу" onMouseDown={event => event.preventDefault()} onClick={() => formatDocx("italic")}><i>I</i></button><button title="Болдырмау" onMouseDown={event => event.preventDefault()} onClick={() => formatDocx("undo")}>↶</button><button title="Қайталау" onMouseDown={event => event.preventDefault()} onClick={() => formatDocx("redo")}>↷</button></div>}{(selected.mimeType.startsWith("text/") || /\.(docx|xlsx|xls|png|jpe?g|pdf)$/i.test(selected.originalName)) && <button onClick={saveFile}><Save />Сақтау</button>}</div>
          {selected.originalName.toLowerCase().endsWith(".docx") ? <div key={`${selected.id}-${docxLoadVersion}`} ref={docxEditor} className="docx-editor" contentEditable suppressContentEditableWarning onInput={event => { setContent(event.currentTarget.innerHTML); setIsDirty(true); }} /> :
            /\.(xlsx|xls)$/i.test(selected.originalName) ? <div className="sheet-editor"><table>{spreadsheet.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={cellIndex}><input value={String(cell ?? "")} onChange={event => { setSpreadsheet(current => current.map((r, i) => i === rowIndex ? r.map((c, j) => j === cellIndex ? event.target.value : c) : r)); setIsDirty(true); }} /></td>)}</tr>)}</table></div> :
            /\.(png|jpe?g)$/i.test(selected.originalName) ? <div className="image-editor"><canvas ref={imageCanvas} onPointerDown={event => { drawing.current = true; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerUp={() => { drawing.current = false; }} onPointerMove={drawOnImage} /></div> :
            /\.pdf$/i.test(selected.originalName) ? <div className="pdf-editor"><iframe className="pdf-viewer" src={`/api/files/${selected.id}/download`} title={selected.originalName} /><div className="pdf-annotation"><textarea value={content} onChange={event => { setContent(event.target.value); setIsDirty(true); }} placeholder="PDF бірінші бетінің төменгі жағына қосылатын мәтін..." /><small>Мәтін бірінші беттің төменгі жағына белгі ретінде қосылады.</small></div></div> :
            selected.mimeType.startsWith("text/") ? <textarea value={content} onChange={event => { setContent(event.target.value); setIsDirty(true); }} /> :
            <div className="binary-preview"><ShieldCheck /><h3>Қарау режимі</h3><p>Бұл формат үшін браузер редакциясы қолжетімсіз.</p><a href={`/api/files/${selected.id}/download`} target="_blank">Файлды жаңа бетте ашу</a></div>}
        </> : <p>Файл таңдаңыз.</p>}</section>}
        {page === "notifications" && <section className="panel"><div className="notification-header"><h3>Хабарламалар</h3><button className="mark-read-button" onClick={markAllNotificationsRead} disabled={!notifications.some(n => !n.read)}>Барлығын оқу</button></div>{notifications.map(n => <article className={n.read ? "notification" : "notification unread"} key={n.id}>
          <b>{n.title}</b>
          {n.metadata ? <div className="notification-grid">
            <span><small>Студент</small><strong>{String(n.metadata.studentName || "")}</strong></span>
            <span><small>{n.metadata.userRole === "ADMIN" ? "Рөлі" : "Student ID"}</small><strong>{n.metadata.userRole === "ADMIN" ? "Әкімші" : String(n.metadata.studentId || "")}</strong></span>
            <span><small>Файл</small><strong>{repairFileName(String(n.metadata.fileName || n.file?.originalName || ""))}</strong></span>
            <span><small>Әрекет</small><strong>Файл өзгертілді</strong></span>
            <span><small>IP мекенжайы</small><strong>{String(n.metadata.ipAddress || "")}</strong></span>
            <span><small>Уақыты</small><strong>{n.metadata.modifiedAt ? new Date(n.metadata.modifiedAt).toLocaleString("kk-KZ") : new Date(n.createdAt).toLocaleString("kk-KZ")}</strong></span>
          </div> : <p>{n.message}</p>}
          <div className="notification-hashes"><small>Ескі SHA-256</small><code>{n.metadata?.oldSha256 || "-"}</code><small>Жаңа SHA-256</small><code>{n.metadata?.newSha256 || "-"}</code></div>
          <button className="details-button" onClick={() => openNotification(n)}>Толығырақ көру</button>
        </article>)}</section>}
        {page === "activity" && <ActivityPage />}
        {page === "users" && <UsersPage />}
      </main>
    </div>
  );
}

function Dashboard({ user, stats, files, onOpen }: { user: User; stats: any; files: FileItem[]; onOpen: (file: FileItem) => void }) {
  return <>
    {user.role === "ADMIN" && <section className="stats"><Stat label="Барлық студенттер" value={stats.students || 0} tone="blue" /><Stat label="Барлық файлдар" value={stats.files || 0} tone="violet" /><Stat label="Өзгертілген файлдар" value={stats.modified || 0} tone="pink" /></section>}
    <section className="panel"><div className="panel-head"><h3>{user.role === "ADMIN" ? "Соңғы файлдар" : "Менің файлдарым"}</h3></div><div className="file-grid">{files.map(file => <article className="file-card" key={file.id} onClick={() => onOpen(file)}><div className="file-icon"><FileText /></div><b>{file.originalName}</b><span className={file.status === "MODIFIED" ? "status modified" : "status"}>{file.status}</span><small>{new Date(file.updatedAt).toLocaleString("kk-KZ")}</small></article>)}</div></section>
  </>;
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return <article className={`stat ${tone}`}><span>{label}</span><strong>{value}</strong></article>;
}

function FilesPage({ files, onOpen, user, onChanged }: { files: FileItem[]; onOpen: (file: FileItem) => void; user: User; onChanged: () => void }) {
  const [deleteError, setDeleteError] = useState("");
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const response = await fetch("/api/files", { method: "POST", credentials: "include", body: new FormData(form) });
    if (!response.ok) alert((await response.json()).message || "Жүктеу қатесі.");
    else { form.reset(); onChanged(); }
  }
  async function deleteFile(file: FileItem) {
    if (!window.confirm(`«${file.originalName}» файлын және барлық нұсқаларын жоясыз ба? Бұл әрекетті қайтару мүмкін емес.`)) return;
    setDeleteError("");
    try {
      await api(`/files/${file.id}`, { method: "DELETE" });
      onChanged();
    } catch (error) {
      setDeleteError((error as Error).message);
    }
  }
  return <section className="panel">{user.role === "ADMIN" && <form className="upload" onSubmit={upload}><input name="file" type="file" required /><input name="description" placeholder="Файл сипаттамасы" /><button className="primary" type="submit">Жүктеу</button></form>}{deleteError && <p className="delete-error" role="alert">{deleteError}</p>}<div className="file-table">{files.map(file => <div className="file-row" key={file.id}><button className="file-open" onClick={() => onOpen(file)}><FileText /><span><b>{file.originalName}</b><small>{file.mimeType}</small></span><strong>{file.status}</strong></button>{user.role === "ADMIN" && <button className="delete-file" aria-label={`${file.originalName} файлын жою`} title="Файлды жою" onClick={() => deleteFile(file)}><Trash2 /></button>}</div>)}</div></section>;
}

function ActivityPage() {
  const [logs, setLogs] = useState<any[]>([]);
  useEffect(() => { api("/activity").then(setLogs).catch(console.error); }, []);
  const actionNames: Record<string, string> = {
    LOGIN: "Жүйеге кірді",
    FILE_UPLOADED: "Файл жүктелді",
    FILE_MODIFIED: "Файл өзгертілді",
    FILE_RESTORED: "Файл қалпына келтірілді",
    FILE_DELETED: "Файл жойылды"
  };
  return <section className="panel"><h3>Әрекеттер журналы</h3><div className="activity">{logs.map(log => <article key={log.id}>
    <span>{actionNames[log.action] || log.action.replaceAll("_", " ")}</span>
    <b>{log.fullName}{log.role === "STUDENT" && log.user?.studentId ? ` · ${log.user.studentId}` : ""}</b>
    <strong>{repairFileName(log.fileName || log.file?.originalName || "—")}</strong>
    <small>{new Date(log.createdAt).toLocaleString("kk-KZ")} · IP: {log.ipAddress || "анықталмады"}</small>
  </article>)}</div></section>;
}

function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  useEffect(() => { api("/admin/users").then(setUsers).catch(console.error); }, []);
  async function toggle(user: any) {
    await api(`/admin/users/${user.id}/status`, { method: "POST", body: JSON.stringify({ active: !user.active }) });
    setUsers(await api("/admin/users"));
  }
  return <section className="panel"><h3>Студенттер</h3><div className="users">{users.map(user => <article key={user.id}><div><b>{user.fullName}</b><small>{user.studentId} · {user.email}</small></div><button onClick={() => toggle(user)}>{user.active ? "Бұғаттау" : "Белсендіру"}</button></article>)}</div></section>;
}
