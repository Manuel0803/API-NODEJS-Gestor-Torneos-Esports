# API Gestor de Torneos Esports — TP Final Programación IV (UTN FRRe)

Backend en Node.js 22 LTS, Express y PostgreSQL bajo Arquitectura Hexagonal para la gestión integral de torneos de videojuegos presenciales y en línea. Resuelve inscripción concurrente con cupos limitados, ventana de confirmación de presencia (*check-in*) con eliminación automática por W.O., generación determinista de llaves con descansos (*byes*), doble reporte de resultados con validación externa de identidad y evidencias (*fail-closed*), resolución de disputas y anulación arbitral con reversión en cascada.

> **Declaración de Reducción de Alcance (Sección 2.1 y 5.9):** Por tratarse de un equipo de **dos (2) integrantes**, aplica la exención oficial de implementar un segundo formato de torneo (*Round Robin*), implementándose exclusivamente **Eliminación Simple** con asignación determinista de descansos (*byes*) y manteniendo el 100% de los requisitos técnicos obligatorios de la Sección 4.

---

## 1. Requisitos y Arranque Rápido (Clon Limpio)

- **Node.js:** `>= 22.0.0` (LTS)
- **Docker y Docker Compose:** Para levantar la instancia de PostgreSQL 16.

```bash
# 1. Copiar variables de entorno (por defecto usa EXTERNAL_ADAPTER_MODE=mock para funcionar sin clonar Django)
cp .env.example .env

# 2. Levantar PostgreSQL en segundo plano
docker compose up -d

# 3. Instalar dependencias exactas
npm ci

# 4. Crear esquema de tablas y cargar los usuarios semilla para los roles
npm run setup

# 5. Iniciar el servidor en desarrollo (http://localhost:3000)
npm run dev

# 6. Ejecutar absolutamente toda la suite de tests automatizados (215 tests)
npm test
```

### Verificación de Salud y Disponibilidad (`Bloque 3`)
- **`GET http://localhost:3000/health`**: Responde `200 OK` indicando que el proceso Node.js está vivo junto con las métricas de lag del Event Loop (`eventLoopLagMs: { p50Ms, p95Ms, p99Ms, maxMs }`).
- **`GET http://localhost:3000/ready`**: Verifica activamente que el pool de PostgreSQL responda (`SELECT 1`) y que las tablas del esquema estén creadas (`200 OK` o `503 Service Unavailable`).

### Integración con el Microservicio Externo Python/Django (`EXTERNAL_ADAPTER_MODE`)
- **Modo Clon Limpio (`EXTERNAL_ADAPTER_MODE=mock`, por defecto en `.env.example`):** La API utiliza los adaptadores deterministas en memoria (`ProveedorIdentidadMemoria`, `AlmacenEvidenciasMemoria`, `NotificadorMemoria`), permitiendo que la cátedra ejecute `npm test` y pruebe todos los flujos sin necesidad de levantar el repositorio de Django.
- **Modo Integración Real (`EXTERNAL_ADAPTER_MODE=http`):** La API se comunica mediante `fetch` con timeout estricto (`AbortSignal.timeout` de `3000ms`), autenticación entre servicios (`X-Service-Token`) y política **Fallar Cerrado (*Fail-Closed*)** contra el microservicio Django en `DJANGO_SERVICE_URL=http://localhost:8000` (`POST /identidad/verificar` y `POST /evidencias`), además de recibir eventos auditados en `POST /api/integracion/eventos`.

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

El repositorio incluye la colección completa de pruebas listas para ejecutar en **[`docs/demo/demo.http`](./docs/demo/demo.http)** (compatible con la extensión *REST Client* de VS Code, Bruno, Insomnia o Postman), cubriendo los **7 puntos obligatorios de la demostración**:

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

- La vulnerabilidad transitiva de `body-parser` (`GHSA-27r3-jxmh-p828`) fue corregida mediante `npm audit fix`.
- **Justificación sobre `zod` (`GHSA-mrhx-c7xc-m3w5`):** El aviso refiere al consumo de memoria al validar colecciones de gran tamaño en `zod < 4.6.6` (cuya actualización automática requiere migrar a la versión mayor `zod@4.x` con cambios incompatibles de API). En este sistema el vector se encuentra **completamente mitigado** en dos capas:
  1. Express corta el stream de entrada mediante `express.json({ limit: '100kb' })` en `src/infra/http/app.js` devolviendo `413 Payload Too Large` antes de invocar a Zod.
  2. Todos los esquemas de arreglos y strings tienen cotas superiores explícitas (`.max(...)`).

---

## 5. Índice de Documentación Técnica (`docs/`)

### Decisiones de Arquitectura (ADRs)
1. [ADR 0001 — Sistema de Módulos (ESM Nativo vs. CommonJS)](./docs/adr/0001-sistema-de-modulos.md)
2. [ADR 0002 — Capa de Persistencia con PostgreSQL (`pg`) y Bloqueo Pesimista](./docs/adr/0002-capa-de-persistencia-postgres.md)
3. [ADR 0003 — Estrategia de Autenticación (JWT Stateless `HS256` vs. Sesiones) y Hashing `argon2id`](./docs/adr/0003-autenticacion-jwt-vs-sesiones.md)
4. [ADR 0004 — Control de Concurrencia (`SELECT ... FOR UPDATE`) e Idempotencia HTTP](./docs/adr/0004-concurrencia-bloqueo-pesimista-e-idempotencia.md)
5. [ADR 0005 — Delegación de Llave de 1024 Participantes y ELO mediante `worker_threads`](./docs/adr/0005-worker-threads-llave-1024-y-elo.md)
6. [ADR 0006 — Modelo de Punteros (`siguiente_partido_id`) para Anulación en Cascada e Integración con Servicio Externo Django](./docs/adr/0006-modelo-punteros-y-anulacion-en-cascada.md)

### Documentos de Diseño, Pruebas, Seguridad y Rendimiento
- [Colección Ejecutable de Pruebas y Demo de los 7 Puntos (`docs/demo/demo.http`)](./docs/demo/demo.http)
- [Catálogo de Endpoints HTTP y Formato RFC 9457 (`docs/api.md`)](./docs/api.md)
- [Análisis de Superficie de Ataque, Matriz STRIDE y Bitácora (`docs/ataque.md`)](./docs/ataque.md)
- [Modelo de Dominio, Invariantes y Máquina de Estados (`docs/modelo.md`)](./docs/modelo.md)
- [Mediciones de Rendimiento y Lag del Event Loop (`docs/mediciones.md`)](./docs/mediciones.md)
