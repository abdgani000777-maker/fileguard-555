# FIM SECURITY — File Integrity Monitoring System

PostgreSQL дерекқоры, JWT cookie authentication, рөлдік құқық, SHA-256 тұтастық тексеруі, жеке студент нұсқалары, IP/әрекет журналдары және Socket.IO хабарламалары бар толыққанды веб-жүйе.

## Орнату

```powershell
Copy-Item .env.example backend\.env
docker compose up -d postgres
npm run install:all
npm run prisma:generate
npm run prisma:migrate
npm run dev:backend
npm run dev:frontend
```

Backend: `http://localhost:4000`

Frontend: `http://localhost:5173`

Бастапқы әкімші `.env` ішіндегі `ADMIN_EMAIL` және `ADMIN_PASSWORD` арқылы сервер іске қосылғанда автоматты жасалады.

## Өндіріс және Render

`render.yaml` бір Web Service конфигурациясын береді. Render PostgreSQL дерекқорын жасаңыз, `DATABASE_URL`, `JWT_SECRET`, `ADMIN_EMAIL` және `ADMIN_PASSWORD` мәндерін енгізіңіз.

Файлдар тұрақты болуы үшін Render Persistent Disk немесе S3 пайдаланыңыз және `UPLOAD_DIR` мәнін тұрақты disk/басқарылатын сақтау каталогына қойыңыз.

## Құқықтар

- ADMIN: файл жүктеу, студентті бұғаттау/қосу, журнал мен хабарламаларды қарау.
- STUDENT: тек өзіне бөлінген файлдарды қарау/өңдеу.
- DOCX файл сайттың ішінде редакцияланады: мәтінді таңдап, қалың/көлбеу, болдырмау/қайталау қолдануға және өзгерісті жеке `.docx` нұсқасы етіп сақтауға болады. HTML арқылы қайта құру барлық күрделі бет орналасуы мен ендірілген нысандарды толық сақтамауы мүмкін.
- XLSX/XLS бірінші парағы кесте ретінде өңделеді; CSV/TXT мәтіндік редакторда өңделеді; PNG/JPG файлдарына браузер ішінде белгі салып сақтауға болады; PDF бірінші бетіне мәтіндік белгі қосылады.
- XLSX/DOCX құжаттарын Microsoft Office-пен барынша үйлесімді толық редакциялау үшін ONLYOFFICE Docs серверін бөлек баптаңыз.
