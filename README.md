# API Gestor de Torneos Esports — TP Final Programación IV (UTN FRRe)

Backend en Node.js 22 LTS, Express y PostgreSQL bajo Arquitectura Hexagonal para la gestión integral de torneos de videojuegos presenciales y en línea. Resuelve inscripción concurrente con cupos limitados, ventana de confirmación de presencia (*check-in*) con eliminación automática por W.O., generación determinista de llaves con descansos (*byes*), doble reporte de resultados con validación externa de identidad y evidencias (*fail-closed*), resolución de disputas y anulación arbitral con reversión en cascada.

> **Declaración de Reducción de Alcance (Sección 2.1 y 5.9):** Por tratarse de un equipo de **dos (2) integrantes**, aplica la exención oficial de implementar un segundo formato de torneo (*Round Robin*), implementándose exclusivamente **Eliminación Simple** con asignación determinista de descansos (*byes*) y manteniendo el 100% de los requisitos técnicos obligatorios de la Sección 4.

> **Guía interactiva paso a paso:** Una vez que levantes la API, abrí **[`docs/guia-uso-y-pruebas.md`](./docs/guia-uso-y-pruebas.md)** para probar todos los endpoints paso a paso (registro, login, cómo copiar el JWT y pegarlo en cada petición, crear torneos y equipos, armar llaves, disputar/anular partidos, simulación 1024 e integración real con Django).

---

## 1. Instalación Desde Cero (Windows y macOS / Linux)

### Requisitos previos
- **Git**
- **Node.js `>= 22.0.0` (LTS)**
- **Docker y Docker Compose** (Docker Desktop en Windows/macOS) para levantar PostgreSQL 16.

---

### Opción A — Windows (PowerShell)

#### 1. Instalar herramientas (si todavía no las tenés)
Abrí **PowerShell** y ejecutá:
```powershell
winget install --id Git.Git -e
winget install --id OpenJS.NodeJS.LTS -e
winget install --id Docker.DockerDesktop -e
```
*(Cerrá y volvé a abrir PowerShell después de instalar, y abrí **Docker Desktop** hasta que indique que el motor está corriendo).*

Verificá las versiones:
```powershell
git --version
node -v
npm -v
docker --version
```
*(Confirmá que `node -v` muestre `v22.x.x` o superior).*

#### 2. Clonar el repositorio y preparar `.env`
```powershell
git clone https://github.com/Manuel0803/API-NODEJS-Gestor-Torneos-Esports.git
cd API-NODEJS-Gestor-Torneos-Esports
Copy-Item .env.example .env
```

#### 3. Levantar PostgreSQL 16 con Docker
```powershell
docker compose up -d
docker compose ps
```
*(Esperá unos segundos hasta que el contenedor `torneos_esports_postgres` figure como `healthy`).*

#### 4. Instalar dependencias, crear tablas y cargar usuarios semilla
```powershell
npm ci
npm run setup
```
Deberías ver: `Esquema aplicado y usuarios semilla cargados`.

#### 5. Iniciar el servidor y verificar
```powershell
npm run dev
```
En **otra terminal PowerShell**, verificá que todo respondió bien:
```powershell
Invoke-RestMethod http://localhost:3000/health
Invoke-RestMethod http://localhost:3000/ready
```
Deben devolver `status: ok` (con métricas `eventLoopLagMs`) y `status: ready` (PostgreSQL conectado).

---

### Opción B — macOS y Linux (Terminal `zsh` / `bash`)

#### 1. Instalar herramientas (si todavía no las tenés)
- **macOS (con Homebrew):**
  ```bash
  brew install git node@22
  brew install --cask docker
  ```
  *(Abrí **Docker Desktop** desde Aplicaciones y esperá a que termine de iniciar).*
- **Linux (Ubuntu / Debian):**
  ```bash
  sudo apt update && sudo apt install -y git curl ca-certificates
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt install -y nodejs docker.io docker-compose-plugin
  sudo usermod -aG docker "$USER"
  ```
  *(Cerrá y volvé a abrir la sesión para aplicar el grupo `docker`, o ejecutá `docker compose` con `sudo`).*

Verificá las versiones:
```bash
git --version
node -v
npm -v
docker compose version
```

#### 2. Clonar, configurar `.env` y levantar PostgreSQL
```bash
git clone https://github.com/Manuel0803/API-NODEJS-Gestor-Torneos-Esports.git
cd API-NODEJS-Gestor-Torneos-Esports
cp .env.example .env
docker compose up -d
```

#### 3. Instalar dependencias, aplicar esquema SQL y sembrar usuarios
```bash
npm ci
npm run setup
```

#### 4. Iniciar el servidor y verificar salud
```bash
npm run dev
```
En otra terminal:
```bash
curl http://localhost:3000/health
curl http://localhost:3000/ready
```

---

### Scripts Disponibles (`package.json`)

| Comando | Qué hace |
| :--- | :--- |
| `npm run dev` | Inicia el servidor en `http://localhost:3000` leyendo `.env` con recarga automática (`--watch`). |
| `npm start` | Inicia el servidor en modo producción. |
| `npm run setup` | Ejecuta `src/infra/db/esquema.sql` y crea los 4 usuarios semilla en PostgreSQL. |
| `npm test` | Ejecuta la suite completa de tests automatizados (Dominio, Adaptadores, HTTP, Seguridad, Integración y Concurrencia contra PostgreSQL). |
| `npm run lint` | Ejecuta el análisis estático con ESLint (debe dar `0` errores). |

---

### Verificación de Salud y Disponibilidad (`Bloque 3`)
- **`GET http://localhost:3000/health`**: Responde `200 OK` indicando que el proceso Node.js está vivo junto con las métricas de lag del Event Loop (`eventLoopLagMs: { p50Ms, p95Ms, p99Ms, maxMs }`).
- **`GET http://localhost:3000/ready`**: Verifica activamente que el pool de PostgreSQL responda (`SELECT 1`) y que las tablas del esquema estén creadas (`200 OK` o `503 Service Unavailable`).

### Integración con el Microservicio Externo Python/Django (`EXTERNAL_ADAPTER_MODE`)
- **Modo Clon Limpio (`EXTERNAL_ADAPTER_MODE=mock`, por defecto en `.env.example`):** La API utiliza adaptadores deterministas en memoria (`ProveedorIdentidadMemoria`, `AlmacenEvidenciasMemoria`, `NotificadorMemoria`), permitiendo que cualquier persona corra `npm test` y pruebe todos los flujos sin clonar ni levantar Django.
- **Modo Integración Real (`EXTERNAL_ADAPTER_MODE=http`):**
  1. Levantá el repositorio [`API-DJANGO-PY-Gestor-Torneos-Esports`](https://github.com/Manuel0803/API-DJANGO-PY-Gestor-Torneos-Esports) en `http://localhost:8000` siguiendo su `README.md`.
  2. Cambiá en el `.env` de este repo: `EXTERNAL_ADAPTER_MODE=http`.
  3. Verificá que ambos `.env` compartan exactamente:
     - `JWT_SECRET=super_secret_jwt_key_esports_2026`
     - `INTERNAL_SERVICE_SECRET=dev-internal-service-secret`
  4. Reiniciá `npm run dev`. A partir de ese momento Express llama a `POST http://localhost:8000/identidad/verificar` y `POST http://localhost:8000/evidencias` con `X-Service-Token`, timeout estricto de `3000ms` y política **Fail-Closed** (`503`), y recibe eventos de Django en `POST http://localhost:3000/api/integracion/eventos`.

---

## 2. Roles del Sistema y Credenciales de Prueba (`npm run setup`)

La contraseña para todos los usuarios semilla se define en la variable `SEED_PASSWORD` del archivo `.env` (por defecto en `.env.example`: **`pinocchio`**).

| Rol | Email de Prueba | Contraseña (`.env.example`) | Permisos Principales |
| :--- | :--- | :--- | :--- |
| `ORGANIZADOR` | `organizador@torneos.test` | `pinocchio` | Crear torneos (`POST /torneos`), cerrar check-in y armar llaves (`POST /torneos/:id/llave`) y ejecutar simulaciones masivas de 1024 equipos (`POST /torneos/simulacion-masiva`). |
| `ARBITRO` | `arbitro@torneos.test` | `pinocchio` | Resolver partidos `EN_DISPUTA` (`POST /partidos/:id/resolver-disputa`) y anular partidos confirmados con reversión en cascada (`POST /partidos/:id/anular`). |
| `CAPITAN` | `capitan@torneos.test` | `pinocchio` | Crear equipos (`POST /equipos`), inscribir a su propio equipo (`POST /torneos/:id/inscripciones`), confirmar check-in (`POST /torneos/:id/checkin`) y reportar resultados (`POST /partidos/:id/reportes`). |
| `JUGADOR` | `jugador@torneos.test` | `pinocchio` | Integrar nóminas de equipos y consultar su agenda de partidos pendientes (`GET /jugadores/me/agenda`). |
| `ESPECTADOR` | *(Sin autenticación)* | — | Consultar el listado de torneos (`GET /torneos`) y la llave pública (`GET /torneos/:id/llave-publica`) sin acceso a datos personales ni evidencias privadas. |

---

## 3. Guía Paso a Paso para Emular y Probar Toda la Aplicación (Para Evaluación)

Tenés dos herramientas listas para probar todo sin adivinar un solo campo:
1. **[`docs/guia-uso-y-pruebas.md`](./docs/guia-uso-y-pruebas.md):** Guía didáctica con ejercicios encadenados paso a paso (comandos para **macOS/Linux `curl`** y **Windows PowerShell**), explicando cómo obtener tokens, pegarlos en cada endpoint y probar seguridad e integración real con Django.
2. **[`docs/demo/demo.http`](./docs/demo/demo.http):** Colección ejecutable directa (compatible con *REST Client* en VS Code, Bruno, Insomnia o Postman) cubriendo los **7 puntos obligatorios de la demostración**:

1. **Inscripción concurrente de 50 equipos sobre 10 cupos (Carrera 1 + Idempotencia):**
   - Prueba interactiva en `docs/demo/demo.http` (sección 1) y test concurrente automatizado contra PostgreSQL:
     `node --test tests/integracion/postgres-carrera-inscripciones.test.js`
2. **Generación determinista de llave de 13 participantes con asignación de 3 descansos (*byes*):**
   - Sección 2 de `docs/demo/demo.http` (`POST /torneos/:id/llave`) y test:
     `node --test tests/dominio/cerrar-checkin-y-armar-llave.test.js`
3. **Ventana de check-in y eliminación automática por no presentarse (`ELIMINADO_WO`):**
   - Sección 3 de `docs/demo/demo.http` (`POST /torneos/:id/checkin` y job periódico en `src/servidor.js`) y test:
     `node --test tests/dominio/torneos-checkin-vencido.test.js`
4. **Partido con doble reporte coincidente (confirmación automática) y reporte contradictorio seguido de resolución arbitral:**
   - Sección 4 de `docs/demo/demo.http` (`POST /partidos/:id/reportes` y `POST /partidos/:id/resolver-disputa`) y test concurrente (Carrera 2):
     `node --test tests/concurrencia/postgres-carrera-partidos.test.js`
5. **Anulación arbitral de un partido confirmado y reversión en cascada de rondas siguientes:**
   - Sección 5 de `docs/demo/demo.http` (`POST /partidos/:id/anular` con `REJUGAR` o `VICTORIA_ADMINISTRATIVA`) y test:
     `node --test tests/http/partidos.test.js`
6. **Consulta a la llave pública sin autenticación demostrando ocultamiento de datos sensibles:**
   - Sección 6 de `docs/demo/demo.http` (`GET /torneos/:id/llave-publica`) y test:
     `node --test tests/seguridad/seguridad-http.test.js`
7. **Llave masiva de 1024 participantes + recálculo de ELO (`ingenuo` vs `worker_threads`):**
   - Endpoint `POST /torneos/simulacion-masiva` y resultados documentados en [`docs/mediciones.md`](./docs/mediciones.md).

---

## 4. Auditoría de Dependencias (`npm audit`)

- Las vulnerabilidades transitivas de `body-parser` (`GHSA-27r3-jxmh-p828`) y `cross-spawn` (`GHSA-ghv9-86vm-4v8m`) fueron corregidas mediante `npm audit fix`.
- **Justificación sobre `zod` (`GHSA-mrhx-c7xc-m3w5`):** El aviso refiere al consumo de memoria al validar colecciones de gran tamaño en `zod < 4.6.6` (cuya actualización automática requiere migrar a la versión mayor `zod@4.x` con cambios incompatibles de API). En este sistema el vector se encuentra **completamente mitigado** en dos capas:
  1. Express corta el stream de entrada mediante `express.json({ limit: '100kb' })` en `src/infra/http/app.js` devolviendo `413 Payload Too Large` antes de invocar a Zod.
  2. Todos los esquemas de arreglos y strings tienen cotas superiores explícitas (`.max(...)`).
- **Nota sobre roles en `POST /auth/registro`:** Para facilitar las pruebas y la demostración académica sin panel administrativo separado, el registro público permite crear cuentas con cualquiera de los 4 roles (`ORGANIZADOR`, `ARBITRO`, `CAPITAN`, `JUGADOR`). En un despliegue productivo, el registro abierto se restringe a `CAPITAN`/`JUGADOR` y los roles privilegiados se asignan internamente.

---

## 5. Solución Rápida de Problemas Comunes

| Problema | Causa probable | Solución |
| :--- | :--- | :--- |
| `npm run setup` falla con `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL no está levantado o todavía está inicializando | Abrí Docker Desktop, corré `docker compose up -d`, esperá 5 segundos y volvé a ejecutar `npm run setup`. |
| Puerto `5432` ocupado al correr `docker compose up -d` | Ya tenés un PostgreSQL local instalado corriendo en Windows/macOS | Detené el servicio local de PostgreSQL o cambiá `DB_PORT=5433` en `.env` y reiniciá `docker compose up -d`. |
| `npm ci` o `node` falla por sintaxis o `--env-file` | Versión de Node.js inferior a `22` | Instalá Node.js 22 LTS (`node -v` debe ser `v22.x` o mayor). |
| `npm test` falla en tests de integración Postgres | El contenedor de Postgres no está corriendo o no corriste `npm run setup` | Ejecutá `docker compose up -d` y `npm run setup` antes de `npm test`. |
| En modo `http` Express devuelve `503 ServicioExternoNoDisponibleError` | Django no está levantado en `:8000`, o su simulador está en `timeout`/`error_500`, o `INTERNAL_SERVICE_SECRET` no coincide | Levantá Django en `:8000`, verificá `GET http://localhost:8000/api/estado-simulador` (`modo: "normal"`) y chequeá `INTERNAL_SERVICE_SECRET` en ambos `.env`. |

---

## 6. Índice de Documentación Técnica (`docs/`)

### Decisiones de Arquitectura (ADRs)
1. [ADR 0001 — Sistema de Módulos (ESM Nativo vs. CommonJS)](./docs/adr/0001-sistema-de-modulos.md)
2. [ADR 0002 — Capa de Persistencia con PostgreSQL (`pg`) y Bloqueo Pesimista](./docs/adr/0002-capa-de-persistencia-postgres.md)
3. [ADR 0003 — Estrategia de Autenticación (JWT Stateless `HS256` vs. Sesiones) y Hashing `argon2id`](./docs/adr/0003-autenticacion-jwt-vs-sesiones.md)
4. [ADR 0004 — Control de Concurrencia (`SELECT ... FOR UPDATE`) e Idempotencia HTTP](./docs/adr/0004-concurrencia-bloqueo-pesimista-e-idempotencia.md)
5. [ADR 0005 — Delegación de Llave de 1024 Participantes y ELO mediante `worker_threads`](./docs/adr/0005-worker-threads-llave-1024-y-elo.md)
6. [ADR 0006 — Modelo de Punteros (`siguiente_partido_id`) para Anulación en Cascada e Integración con Servicio Externo Django](./docs/adr/0006-modelo-punteros-y-anulacion-en-cascada.md)

### Documentos de Diseño, Pruebas, Seguridad y Rendimiento
- [Guía Práctica Paso a Paso y Ejercicios (`docs/guia-uso-y-pruebas.md`)](./docs/guia-uso-y-pruebas.md)
- [Colección Ejecutable de Pruebas y Demo de los 7 Puntos (`docs/demo/demo.http`)](./docs/demo/demo.http)
- [Catálogo de Endpoints HTTP y Formato RFC 9457 (`docs/api.md`)](./docs/api.md)
- [Análisis de Superficie de Ataque, Matriz STRIDE y Bitácora (`docs/ataque.md`)](./docs/ataque.md)
- [Modelo de Dominio, Invariantes y Máquina de Estados (`docs/modelo.md`)](./docs/modelo.md)
- [Mediciones de Rendimiento y Lag del Event Loop (`docs/mediciones.md`)](./docs/mediciones.md)
