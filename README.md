# FileGuard

FileGuard — PostgreSQL дерекқоры негізіндегі рөлдік құқықты, SHA-256 тұтастық тексеруі бар файл басқару жүйесі.

## Windows/VS Code орнату

1. Орнату:
   - Node.js 20 LTS
   - PostgreSQL 16
   - Docker Desktop (ONLYOFFICE және PostgreSQL үшін ең оңай нұсқа)
   - Visual Studio Code
2. Жоба түбірінде `.env.example` файлын көшіріп, backend каталогында `.env` жасаңыз:
   ```powershell
   Copy-Item .env.example backend\.env
   ```
3. `.env` ішіндегі `JWT_SECRET`, `ADMIN_CODE`, `DATABASE_URL` және URL мәндерін толтырыңыз.
4. PostgreSQL-қызметті Docker арқылы іске қосу:
   ```powershell
   docker compose up -d postgres
   ```
   Немесе PostgreSQL-ге қолмен `fileguard` дерекқорын жасаңыз.
5. Пакеттерді орнату:
   ```powershell
   npm run install:all
   ```
6. Prisma клиенті мен migration:
   ```powershell
   npm run prisma:generate --prefix backend
   npm run prisma:migrate --prefix backend
   ```
   Миграция сұрағанда migration атына `init` жазуға болады.
7. Backend іске қосу:
   ```powershell
   npm run dev:backend
   ```
8. Frontend жаңа терминалда:
   ```powershell
   npm run dev:frontend
   ```
9. Браузер: `http://localhost:5173`
10. Қызмет тексеруі: `http://localhost:4000/api/health`

## ONLYOFFICE

Docker арқылы:
```powershell
docker compose up -d onlyoffice
```

`backend/.env` ішінде:
```env
ONLYOFFICE_SERVER_URL=http://localhost:8080
ONLYOFFICE_CALLBACK_URL=http://host.docker.internal:4000/api/onlyoffice/callback
BACKEND_URL=http://host.docker.internal:4000
```

`ONLYOFFICE_JWT_SECRET` үшін бөлек ұзын кездейсоқ кілт орнатыңыз. ONLYOFFICE-ты сол құпиясөзбен іске қосыңыз:
```powershell
docker compose --env-file backend\.env up -d onlyoffice
```

Docker Desktop алғаш рет іске қосылғанда WSL2/виртуализацияны қосып, Windows-ты қайта жүктеуді сұрауы мүмкін. ONLYOFFICE бапталмаған кезде DOCX/XLSX көру режимінде қалады; толық браузерлік өңдеу Docs сервері іске қосылғанда ғана белсенді болады.

DOCX/XLSX құжаты ONLYOFFICE ішінде сақталғанда немесе жабылғанда, сақтау callback-ы жаңа нұсқаны FileGuard-қа жазады. Өзгерісті файлдар тізімінде көру үшін бетті жаңартыңыз.

## Render-ге жариялау (тегін демо)

Render-де GitHub репозиторийін таңдап, бір **Web Service** жасаңыз. Root Directory бос қалсын.

- Build Command:
  ```sh
  npm install --include=dev --prefix backend && npm install --include=dev --prefix frontend && npm run prisma:generate --prefix backend && npm run build
  ```
- Start Command:
  ```sh
  npm run prisma:migrate:deploy --prefix backend && npm start --prefix backend
  ```
- Instance Type: `Free`

Алдымен Render Postgres дерекқорын құрып, Web Service-пен бір өңірді таңдаңыз. Backend қызметінің Environment бөлімінде:

| Key | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Render Postgres-тің **Internal Database URL** мәні |
| `JWT_SECRET` | Ұзын, кездейсоқ құпия кілт |
| `ADMIN_CODE` | Тек әкімшіге арналған, кездейсоқ код |
| `CORS_ORIGIN` | Web Service-тің `https://...onrender.com` мекенжайы |
| `UPLOAD_DIR` | `uploads` |
| `MAX_FILE_SIZE_MB` | `50` |

`PORT` мәнін Render өзі береді. Тегін нұсқада сайт бір доменнен frontend пен API-ді бірге ұсынады, бірақ жүктелген файлдар сервис қайта іске қосылғанда, ұйқыдан оянғанда немесе қайта жарияланғанда жоғалуы мүмкін. Render-дің тегін Postgres базасы 30 күннен соң аяқталады. Тұрақты қолдану үшін файлдар мен дерекқорға тұрақты сақтау шешімін таңдаңыз. Render-де ONLYOFFICE құжат серверін тегін іске қосу қарастырылмаған; ONLYOFFICE айнымалыларын қоспасаңыз, құжаттар өңдеусіз/алдын ала қарау режимінде болады.

## Негізгі теңшелімдер

- Тіркелген ADMIN кодын тек backend `.env` ішінде сақтаңыз.
- JWT httpOnly және same-site cookie ішінде сақталады.
- Trust proxy режимі әдепкіде тек loopback диапазонына шектелген.
- Файл атаулары Unicode NFC және бастапқы атаумен сақталады.
- Физикалық файл аты UUID негізінде жасалады.
- Максималды файл көлемі: `MAX_FILE_SIZE_MB`.
- Қолдайтын форматтар: DOCX, XLSX, XLS, PDF, TXT, PNG, JPG, JPEG, ZIP.

## Командалар

```powershell
npm run dev:backend
npm run dev:frontend
npm run build
npm run prisma:generate --prefix backend
npm run prisma:migrate --prefix backend
npm test --prefix backend
```
