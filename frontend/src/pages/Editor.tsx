import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Download, Eye, FileText, Info, Save, ShieldCheck } from "lucide-react";
import { renderAsync } from "docx-preview";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import type { FileItem } from "../types";

type Integrity = "GREEN" | "RED" | "YELLOW";
type OfficeConfig = {
  documentServerUrl: string;
  documentType: string;
  document: Record<string, unknown>;
  editorConfig: Record<string, unknown>;
  token: string;
};
type OfficeEditor = { destroyEditor?: () => void };
type OfficeApi = { DocEditor: new (id: string, config: Record<string, unknown>) => OfficeEditor };
type OfficeApiError = { data?: { errorCode?: number; errorDescription?: string } };

let officeApiPromise: Promise<OfficeApi> | null = null;

function loadOfficeApi(scriptUrl: string): Promise<OfficeApi> {
  const docsApi = (window as Window & { DocsAPI?: OfficeApi }).DocsAPI;
  if (docsApi) return Promise.resolve(docsApi);
  if (officeApiPromise) return officeApiPromise;

  officeApiPromise = new Promise<OfficeApi>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${scriptUrl}"]`);
    let settled = false;
    let timeout = 0;
    let poll = 0;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      window.clearInterval(poll);
      script?.removeEventListener("load", check);
      script?.removeEventListener("error", onError);
      if (error) {
        reject(error);
        return;
      }
      const loadedApi = (window as Window & { DocsAPI?: OfficeApi }).DocsAPI;
      if (loadedApi) resolve(loadedApi);
      else reject(new Error("ONLYOFFICE редактор API-сын жүктей алмады."));
    };
    const check = () => {
      if ((window as Window & { DocsAPI?: OfficeApi }).DocsAPI) finish();
    };
    const onError = () => finish(new Error("ONLYOFFICE Docs-қа қосыла алмады. Контейнердің жұмыс істеп тұрғанын тексеріңіз."));

    if (!script) {
      script = document.createElement("script");
      script.src = scriptUrl;
      script.async = true;
    }
    script.addEventListener("load", check, { once: true });
    script.addEventListener("error", onError, { once: true });
    timeout = window.setTimeout(() => finish(new Error("ONLYOFFICE редактор API-сын жүктеу уақыты аяқталды.")), 15000);
    poll = window.setInterval(check, 100);
    if (!document.querySelector(`script[src="${scriptUrl}"]`)) document.head.appendChild(script);
    check();
  }).catch(error => {
    officeApiPromise = null;
    throw error;
  });

  return officeApiPromise;
}

function isDocx(name: string) {
  return /\.docx$/i.test(name);
}

function isOfficeDocument(name: string) {
  return /\.(docx|xlsx|xls)$/i.test(name);
}

function canEditFile(file: any, user: { id: string; role: string } | null) {
  if (user?.role === "ADMIN") return true;
  const permissions = Array.isArray(file.permissions) ? file.permissions : file.permissions ? [file.permissions] : [];
  return Boolean(permissions.some((permission: any) => permission.userId === user?.id && permission.canEdit && !permission.suspended));
}

async function getPreview(fileId: string) {
  const response = await fetch(`/api/files/${fileId}/preview`, { credentials: "include" });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.message || "Файлды ашу мүмкін болмады.");
  }
  const integrity = response.headers.get("X-FileGuard-Integrity") as Integrity | null;
  return { blob: await response.blob(), integrity: integrity || "YELLOW" };
}

export default function Editor() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const [file, setFile] = useState<FileItem | null>(null);
  const [content, setContent] = useState("");
  const [token, setToken] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [integrity, setIntegrity] = useState<Integrity>("YELLOW");
  const [officeConfig, setOfficeConfig] = useState<OfficeConfig | null>(null);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const docxContainer = useRef<HTMLDivElement>(null);
  const officeEditor = useRef<OfficeEditor | null>(null);
  const lockToken = useRef("");

  useEffect(() => {
    let active = true;
    let acquiredToken = "";
    setLoading(true);
    setFile(null);
    setContent("");
    setPreviewUrl("");
    setOfficeConfig(null);
    setToken("");
    setMessage("");

    async function load() {
      let loadedOfficeConfig: OfficeConfig | null = null;
      try {
        const currentFile = await api<any>(`/api/files/${id}`);
        if (!active) return;
        setFile(currentFile);

        if ((/\.txt$/i.test(currentFile.originalName) || isOfficeDocument(currentFile.originalName)) && canEditFile(currentFile, user)) {
          try {
            const lock = await api<{ token: string }>(`/api/files/${id}/lock`, { method: "POST" });
            acquiredToken = lock.token;
            lockToken.current = acquiredToken;
            if (!active) {
              void api(`/api/files/${id}/lock`, { method: "DELETE", body: JSON.stringify({ token: acquiredToken }) }).catch(() => undefined);
              return;
            }
            setToken(acquiredToken);
            if (isOfficeDocument(currentFile.originalName)) {
              try {
                const config = await api<OfficeConfig>(`/api/files/${id}/onlyoffice`);
                if (active) loadedOfficeConfig = config;
              } catch (error) {
                setMessage(`${error instanceof Error ? error.message : "ONLYOFFICE қосылмады."} Құжатты әзірше көру режимінде аштық.`);
                await api(`/api/files/${id}/lock`, { method: "DELETE", body: JSON.stringify({ token: acquiredToken }) }).catch(() => undefined);
                acquiredToken = "";
                lockToken.current = "";
                setToken("");
              }
            }
          } catch (error) {
            if (/\.txt$/i.test(currentFile.originalName)) throw error;
            setMessage(`${error instanceof Error ? error.message : "Өңдеу құлпы алынбады."} Құжатты көру режимінде аштық.`);
          }
        }

        const preview = await getPreview(id);
        if (!active) return;
        setIntegrity(preview.integrity);
        if (/\.txt$/i.test(currentFile.originalName)) {
          setContent(await preview.blob.text());
        } else {
          setPreviewUrl(URL.createObjectURL(preview.blob));
        }
        if (loadedOfficeConfig) setOfficeConfig(loadedOfficeConfig);
      } catch (error) {
        if (active) {
          setMessage(error instanceof Error ? error.message : "Файлды ашу кезінде қате шықты.");
          if (loadedOfficeConfig) setOfficeConfig(loadedOfficeConfig);
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      if (acquiredToken) {
        if (lockToken.current === acquiredToken) lockToken.current = "";
        void api(`/api/files/${id}/lock`, { method: "DELETE", body: JSON.stringify({ token: acquiredToken }) }).catch(() => undefined);
      }
    };
  }, [id, user?.id, user?.role]);

  useEffect(() => {
    if (!officeConfig) return;
    let active = true;
    const scriptUrl = `${officeConfig.documentServerUrl.replace(/\/$/, "")}/web-apps/apps/api/documents/api.js`;
    void loadOfficeApi(scriptUrl).then(docsApi => {
      if (!active) return;
      officeEditor.current?.destroyEditor?.();
      officeEditor.current = new docsApi.DocEditor("onlyoffice-editor", {
        documentType: officeConfig.documentType,
        document: officeConfig.document,
        editorConfig: officeConfig.editorConfig,
        token: officeConfig.token,
        width: "100%",
        height: "100%",
        type: "desktop",
        events: {
          onDocumentReady: () => setMessage(""),
          onError: (event: OfficeApiError) => {
            const description = event.data?.errorDescription || "Құжатты ашу мүмкін болмады.";
            const code = event.data?.errorCode;
            setMessage(code === undefined ? description : `ONLYOFFICE қатесі (${code}): ${description}`);
          }
        }
      });
    }).catch(error => {
      if (active) {
        setMessage(error instanceof Error ? error.message : "ONLYOFFICE редакторын іске қосу мүмкін болмады.");
        setOfficeConfig(null);
      }
    });
    return () => {
      active = false;
      officeEditor.current?.destroyEditor?.();
      officeEditor.current = null;
    };
  }, [officeConfig]);

  useEffect(() => {
    if (!previewUrl || !file || !isDocx(file.originalName) || !docxContainer.current) return;
    if (officeConfig) return;
    let active = true;
    const container = docxContainer.current;
    container.replaceChildren();
    fetch(previewUrl)
      .then(response => response.arrayBuffer())
      .then(buffer => {
        if (!active) return;
        return renderAsync(buffer, container, container, {
          className: "fileguard-docx",
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: true,
          breakPages: true
        });
      })
      .catch(() => {
        if (active) setMessage("DOCX құжатын көрсету мүмкін болмады. Файл бүлінген немесе пішімі қолдау көрсетілмейді.");
      });
    return () => {
      active = false;
      container.replaceChildren();
    };
  }, [previewUrl, file, officeConfig]);

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      void api(`/api/files/${id}/lock/refresh`, { method: "POST", body: JSON.stringify({ token }) })
        .catch(error => setMessage(error instanceof Error ? error.message : "Өңдеу құлпын жаңарту мүмкін болмады."));
    }, 10 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [id, token]);

  const save = async () => {
    if (!token || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const result = await api<{ message: string; sha256?: string }>(`/api/files/${id}/save`, {
        method: "POST",
        body: JSON.stringify({ content, token, description: "Пайдаланушы мәтіндік файлды сақтады." })
      });
      setMessage(result.message);
      if (result.sha256 && file) setFile({ ...file, sha256: result.sha256, updatedAt: new Date().toISOString() });
      setIntegrity("GREEN");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Сақтау мүмкін болмады.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="card">Файл ашылуда...</div>;
  if (!file) return <div className="error">{message || "Файл табылмады."}</div>;

  const editableText = /\.txt$/i.test(file.originalName) && Boolean(token);
  const isImage = /\.(png|jpe?g)$/i.test(file.originalName);
  const isPdf = /\.pdf$/i.test(file.originalName);
  const isText = /\.txt$/i.test(file.originalName);
  const isZip = /\.zip$/i.test(file.originalName);
  const permissions = Array.isArray(file.permissions) ? file.permissions : file.permissions ? [file.permissions] : [];
  const canDownload = user?.role === "ADMIN" || permissions.some(permission => permission.userId === user?.id && permission.canDownload && !permission.suspended);

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm text-slate-500"><FileText size={17}/><span>Файлды қарау</span></div>
          <h1 className="mt-2 break-all text-2xl font-bold text-navy">{file.originalName}</h1>
          <p className="page-subtitle">Соңғы жаңарту: {new Date(file.updatedAt).toLocaleString("kk-KZ")}</p>
        </div>
        {isText && (
          <button className="primary" onClick={save} disabled={!editableText || saving}>
            <Save size={17}/>{saving ? "Сақталуда..." : "Сақтау"}
          </button>
        )}
      </header>

      <div className={`mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border px-4 py-3 text-sm ${
        integrity === "GREEN" ? "border-emerald-200 bg-emerald-50 text-emerald-800" :
        integrity === "RED" ? "border-red-200 bg-red-50 text-red-800" :
        "border-amber-200 bg-amber-50 text-amber-900"
      }`}>
        <span className="inline-flex items-center gap-2 font-semibold">
          <ShieldCheck size={17}/>
          {integrity === "GREEN" ? "SHA-256 тұтастығы расталды" : integrity === "RED" ? "SHA-256 сәйкес келмеді" : "Тұтастықты тексеру орындалмады"}
        </span>
        <span className="text-xs">Хэш: <code className="break-all">{file.sha256}</code></span>
      </div>

      {message && <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-800">{message}</div>}

      {officeConfig && (
        <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <span className="font-semibold text-slate-700">Браузерде өңдеу · {user?.fullName}</span>
            <span className="text-xs text-emerald-700">Құжат сервері қосылды</span>
          </div>
          <div className="h-[78vh] min-h-[500px] w-full">
            <div id="onlyoffice-editor" className="h-full w-full" />
          </div>
        </section>
      )}

      <section className={`mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${officeConfig ? "hidden" : ""}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2 font-semibold text-slate-700"><Eye size={17} className="text-blue-600"/>Алдын ала қарау</div>
          {isText && <span className="text-xs text-slate-500">{editableText ? `Өңдеу құлпы: ${user?.fullName}` : "Тек көру"}</span>}
          {!isText && <span className="text-xs text-slate-500">{officeConfig ? "ONLYOFFICE редакторы белсенді" : "Алдын ала қарау; бастапқы файл өзгертілмейді"}</span>}
          {canDownload && (
            <a className="secondary" href={`/api/files/${file.id}/download`}><Download size={16}/>Жүктеп алу</a>
          )}
        </div>

        {isText && (
          <textarea
            aria-label="Мәтіндік файл"
            className="min-h-[65vh] w-full resize-y border-0 px-5 py-4 font-mono text-sm leading-6 focus:ring-0"
            value={content}
            onChange={event => setContent(event.target.value)}
            readOnly={!editableText}
            spellCheck={false}
          />
        )}

        {isDocx(file.originalName) && <div ref={docxContainer} className="fileguard-docx-preview min-h-[65vh] overflow-auto bg-slate-100 p-4 sm:p-8" />}

        {isPdf && previewUrl && <iframe title={file.originalName} src={previewUrl} className="h-[75vh] w-full bg-slate-100"/>}

        {isImage && previewUrl && (
          <div className="grid min-h-[60vh] place-items-center bg-slate-100 p-6">
            <img src={previewUrl} alt={file.originalName} className="max-h-[70vh] max-w-full rounded-lg object-contain shadow"/>
          </div>
        )}

        {isZip && (
          <div className="p-8 text-center">
            <FileText size={36} className="mx-auto text-slate-400"/>
            <h2 className="mt-3 font-semibold text-slate-800">ZIP архиві</h2>
            <p className="mt-2 text-sm text-slate-500">Архив ішіндегі файлдарды қарау үшін оны жүктеп алу рұқсаты қажет.</p>
          </div>
        )}

        {!isText && !isDocx && !isPdf && !isImage && !isZip && (
          <div className="p-8 text-center">
            <Info size={32} className="mx-auto text-amber-500"/>
            <h2 className="mt-3 font-semibold text-slate-800">Бұл файлға браузерлік алдын ала қарау қолжетімсіз</h2>
            <p className="mt-2 text-sm text-slate-500">Файл серверде сақтаулы; бастапқы нұсқасы өзгертілмейді.</p>
          </div>
        )}
      </section>

      {isOfficeDocument(file.originalName) && !officeConfig && <p className="mt-3 text-xs text-slate-500">DOCX/XLSX көру режимінде ашылды. Өңдеу үшін әкімші файлға өңдеу рұқсатын берген және ONLYOFFICE Docs сервері қосулы болуы керек.</p>}
    </div>
  );
}
