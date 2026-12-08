export default function Reports(){
 const url=(params:string)=>`/api/reports/excel${params}`;
 return <div><h1 className="page-title">Excel есептері</h1><p className="page-subtitle">Барлық деректер PostgreSQL дерекқорынан экспортталады</p><div className="mt-6 grid gap-4 md:grid-cols-2">
 <a className="card block text-navy hover:border-blue-300" href={url("")}><b>Барлық әрекеттер</b><p className="mt-2 text-sm text-slate-500">Толық audit log есептерін жүктеу</p></a>
 <a className="card block text-navy hover:border-blue-300" href={url("?from=2026-01-01&to=2026-12-31")}><b>Белгілі күн аралығы</b><p className="mt-2 text-sm text-slate-500">Нақты күндерді API сұранысына қоюға болады</p></a>
 </div></div>
}
