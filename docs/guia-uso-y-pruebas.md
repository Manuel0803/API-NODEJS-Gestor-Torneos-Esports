# Guía Práctica Paso a Paso y Ejercicios — API Gestor de Torneos Esports (`:3000`)

Esta guía está pensada para que cualquier persona (en **Windows PowerShell**, **macOS / Linux**, o usando **Postman / Bruno / Insomnia**) pueda recorrer **toda la API de punta a punta**: cómo crear usuarios, cómo iniciar sesión, **de dónde sacar el token JWT, dónde pegarlo**, y cómo encadenar los IDs para crear torneos, inscribir equipos, hacer check-in, generar llaves, reportar partidos, resolver disputas, anular en cascada y probar la integración real con Django.

> **Requisito:** Tener PostgreSQL levantado (`docker compose up -d`), el esquema y semillas aplicados (`npm run setup`) y el servidor corriendo (`npm run dev` en `http://localhost:3000`). Ver [`README.md`](../README.md).

---

## Conceptos Rápidos Antes de Empezar

1. **¿Cómo me autentico?**
   - Llamás a `POST /auth/login` con `email` y `password`.
   - La respuesta devuelve un campo **`accessToken`** (dura 2 horas).
   - En cada petición protegida pegás ese valor en el header:
     ```http
     Authorization: Bearer <PEGA_AQUI_TU_ACCESS_TOKEN>
     ```
2. **¿Qué es `Idempotency-Key`?**
   - Todas las rutas `POST` que modifican estado (`/torneos`, `/equipos`, `/partidos/...`) aceptan el header opcional `Idempotency-Key: <texto-unico>`.
   - Si repetís la misma petición con la misma clave (por ejemplo por un corte de internet), el servidor **no duplica la operación**: te devuelve la respuesta original con el header `Idempotent-Replayed: true`. Si cambiás el cuerpo usando la misma clave, responde `422`.
3. **¿Cómo vienen los errores?**
   - Todos los errores cumplen **RFC 9457 (`application/problem+json`)** e incluyen `title`, `status`, `detail` y `correlationId`.

---

## Ejercicio 1 — Verificar Salud del Servidor y de PostgreSQL (`GET /health` y `GET /ready`)

Son públicos (no requieren token).

- **macOS / Linux:**
  ```bash
  curl http://localhost:3000/health
  curl http://localhost:3000/ready
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod http://localhost:3000/health
  Invoke-RestMethod http://localhost:3000/ready
  ```
- **Resultado esperado (`200 OK`):**
  - `/health` devuelve `{"status":"ok","eventLoopLagMs":{"p50Ms":...,"p95Ms":...,"p99Ms":...,"maxMs":...}}`.
  - `/ready` devuelve `{"status":"ready"}`.

---

## Ejercicio 2 — Crear un Usuario Nuevo, Loguearte y Consultar tu Perfil (`/auth`)

### 2.1 Registrar un usuario nuevo (`POST /auth/registro`)
Roles válidos: `ORGANIZADOR`, `ARBITRO`, `CAPITAN`, `JUGADOR`. Vamos a registrar un **segundo capitán** (así después podemos enfrentar 2 equipos distintos en un partido real):

- **macOS / Linux:**
  ```bash
  curl -X POST http://localhost:3000/auth/registro \
    -H "Content-Type: application/json" \
    -d '{
      "email": "capitan2@torneos.test",
      "password": "ClaveSegura123!",
      "nombreUsuario": "capitan2",
      "gamerTag": "CapitanDos#LAS",
      "rol": "CAPITAN"
    }'
  ```
- **Windows (PowerShell):**
  ```powershell
  $cap2 = Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/registro `
    -ContentType "application/json" `
    -Body '{"email":"capitan2@torneos.test","password":"ClaveSegura123!","nombreUsuario":"capitan2","gamerTag":"CapitanDos#LAS","rol":"CAPITAN"}'
  $cap2
  $CAPITAN2_ID = $cap2.id
  ```
- **Resultado esperado (`201 Created`):** usuario creado (con `id` UUID y sin exponer `passwordHash`).

### 2.2 Iniciar sesión con ese usuario (`POST /auth/login`) y copiar el `accessToken`
- **macOS / Linux:**
  ```bash
  LOGIN_CAP2=$(curl -s -X POST http://localhost:3000/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"capitan2@torneos.test","password":"ClaveSegura123!"}')
  echo "$LOGIN_CAP2"
  TOKEN_CAP2=$(echo "$LOGIN_CAP2" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.accessToken)")
  CAPITAN2_ID=$(echo "$LOGIN_CAP2" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.usuario.id)")
  ```
- **Windows (PowerShell):**
  ```powershell
  $loginCap2 = Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/login `
    -ContentType "application/json" `
    -Body '{"email":"capitan2@torneos.test","password":"ClaveSegura123!"}'
  $TOKEN_CAP2  = $loginCap2.accessToken
  $CAPITAN2_ID = $loginCap2.usuario.id
  ```

### 2.3 Pegar el token en `GET /auth/me` para comprobar tu identidad
- **macOS / Linux:**
  ```bash
  curl http://localhost:3000/auth/me -H "Authorization: Bearer $TOKEN_CAP2"
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod http://localhost:3000/auth/me -Headers @{ Authorization = "Bearer $TOKEN_CAP2" }
  ```
- **Resultado esperado (`200 OK`):** perfil del usuario logueado (`id`, `email`, `nombreUsuario`, `gamerTag`, `rol`, `puntosElo`).

---

## Ejercicio 3 — Loguearte con los 4 Usuarios Semilla (`npm run setup`)

La contraseña por defecto en `.env.example` es **`pinocchio`**. Guardamos los 4 tokens (y los IDs de usuario) en variables para usarlos en el resto de los ejercicios:

- **macOS / Linux:**
  ```bash
  TOKEN_ORG=$(curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"organizador@torneos.test","password":"pinocchio"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken)")
  TOKEN_ARB=$(curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"arbitro@torneos.test","password":"pinocchio"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken)")
  LOGIN_CAP=$(curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"capitan@torneos.test","password":"pinocchio"}')
  TOKEN_CAP=$(echo "$LOGIN_CAP" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken)")
  LOGIN_JUG=$(curl -s -X POST http://localhost:3000/auth/login -H "Content-Type: application/json" -d '{"email":"jugador@torneos.test","password":"pinocchio"}')
  TOKEN_JUG=$(echo "$LOGIN_JUG" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).accessToken)")
  JUGADOR_ID=$(echo "$LOGIN_JUG" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).usuario.id)")
  ```
- **Windows (PowerShell):**
  ```powershell
  $TOKEN_ORG = (Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/login -ContentType "application/json" -Body '{"email":"organizador@torneos.test","password":"pinocchio"}').accessToken
  $TOKEN_ARB = (Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/login -ContentType "application/json" -Body '{"email":"arbitro@torneos.test","password":"pinocchio"}').accessToken
  $loginCap  = Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/login -ContentType "application/json" -Body '{"email":"capitan@torneos.test","password":"pinocchio"}'
  $TOKEN_CAP = $loginCap.accessToken
  $loginJug  = Invoke-RestMethod -Method Post -Uri http://localhost:3000/auth/login -ContentType "application/json" -Body '{"email":"jugador@torneos.test","password":"pinocchio"}'
  $TOKEN_JUG  = $loginJug.accessToken
  $JUGADOR_ID = $loginJug.usuario.id
  ```

---

## Ejercicio 4 — Ciclo Completo de un Torneo (Crear → Inscribir → Check-in → Armar Llave → Agenda)

> **Tip sobre ventanas de fechas:** Para poder probar **inscripción** y **check-in** hoy mismo sin esperar, vamos a crear el torneo con `fechaCierreInscripcion` en el futuro cercano y la ventana `[inicioCheckin, finCheckin]` abierta **ahora** (o en 2 minutos según el paso). Usamos el truco de fechas relativas o ajustables a tu hora UTC actual.

### 4.1 Crear el torneo (`POST /torneos`, rol `ORGANIZADOR`) + Probar Idempotencia
Calculamos una ventana de check-in activa en este preciso instante (`inicioCheckin` hace 5 minutos, `fechaCierreInscripcion` en +30 minutos, `finCheckin` en +60 minutos):

- **macOS / Linux:**
  ```bash
  CIERRE=$(node -e "console.log(new Date(Date.now()+30*60000).toISOString())")
  INICIO_CK=$(node -e "console.log(new Date(Date.now()-5*60000).toISOString())")
  FIN_CK=$(node -e "console.log(new Date(Date.now()+60*60000).toISOString())")

  TORNEO_JSON=$(curl -s -X POST http://localhost:3000/torneos \
    -H "Authorization: Bearer $TOKEN_ORG" \
    -H "Idempotency-Key: guia-torneo-001" \
    -H "Content-Type: application/json" \
    -d "{
      \"nombre\": \"Copa Invierno Valorant\",
      \"juego\": \"Valorant\",
      \"cupoMaximo\": 8,
      \"tamanoEquipo\": 1,
      \"semillaSorteo\": \"semilla-guia-2026\",
      \"fechaCierreInscripcion\": \"$CIERRE\",
      \"inicioCheckin\": \"$INICIO_CK\",
      \"finCheckin\": \"$FIN_CK\"
    }")
  echo "$TORNEO_JSON"
  TORNEO_ID=$(echo "$TORNEO_JSON" | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).id)")
  ```
- **Windows (PowerShell):**
  ```powershell
  $CIERRE    = (Get-Date).ToUniversalTime().AddMinutes(30).ToString("yyyy-MM-ddTHH:mm:ssZ")
  $INICIO_CK = (Get-Date).ToUniversalTime().AddMinutes(-5).ToString("yyyy-MM-ddTHH:mm:ssZ")
  $FIN_CK    = (Get-Date).ToUniversalTime().AddMinutes(60).ToString("yyyy-MM-ddTHH:mm:ssZ")

  $bodyTorneo = @{
    nombre = "Copa Invierno Valorant"
    juego = "Valorant"
    cupoMaximo = 8
    tamanoEquipo = 1
    semillaSorteo = "semilla-guia-2026"
    fechaCierreInscripcion = $CIERRE
    inicioCheckin = $INICIO_CK
    finCheckin = $FIN_CK
  } | ConvertTo-Json

  $torneo = Invoke-RestMethod -Method Post -Uri http://localhost:3000/torneos `
    -Headers @{ Authorization = "Bearer $TOKEN_ORG"; "Idempotency-Key" = "guia-torneo-001" } `
    -ContentType "application/json" `
    -Body $bodyTorneo
  $torneo
  $TORNEO_ID = $torneo.id
  ```
- **Probar Idempotencia:** si volvés a mandar exactamente el mismo `POST /torneos` con `Idempotency-Key: guia-torneo-001`, te devuelve el **mismo `TORNEO_ID`** sin crear uno duplicado (y el header `Idempotent-Replayed: true`).

### 4.2 Listar torneos (`GET /torneos`, público)
```bash
curl http://localhost:3000/torneos
```

### 4.3 Crear 2 equipos (`POST /equipos`, rol `CAPITAN`) y listar tus equipos (`GET /equipos`)
- **macOS / Linux:**
  ```bash
  EQUIPO1_ID=$(curl -s -X POST http://localhost:3000/equipos \
    -H "Authorization: Bearer $TOKEN_CAP" \
    -H "Idempotency-Key: guia-eq-1" \
    -H "Content-Type: application/json" \
    -d '{"nombre":"Dragones LAS"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).id)")

  EQUIPO2_ID=$(curl -s -X POST http://localhost:3000/equipos \
    -H "Authorization: Bearer $TOKEN_CAP2" \
    -H "Idempotency-Key: guia-eq-2" \
    -H "Content-Type: application/json" \
    -d '{"nombre":"Titanes Sur"}' | node -e "console.log(JSON.parse(require('fs').readFileSync(0,'utf8')).id)")

  curl http://localhost:3000/equipos -H "Authorization: Bearer $TOKEN_CAP"
  ```
- **Windows (PowerShell):**
  ```powershell
  $EQUIPO1_ID = (Invoke-RestMethod -Method Post -Uri http://localhost:3000/equipos -Headers @{ Authorization = "Bearer $TOKEN_CAP"; "Idempotency-Key" = "guia-eq-1" } -ContentType "application/json" -Body '{"nombre":"Dragones LAS"}').id
  $EQUIPO2_ID = (Invoke-RestMethod -Method Post -Uri http://localhost:3000/equipos -Headers @{ Authorization = "Bearer $TOKEN_CAP2"; "Idempotency-Key" = "guia-eq-2" } -ContentType "application/json" -Body '{"nombre":"Titanes Sur"}').id
  Invoke-RestMethod http://localhost:3000/equipos -Headers @{ Authorization = "Bearer $TOKEN_CAP" }
  ```

### 4.4 Inscribir ambos equipos en el torneo (`POST /torneos/:id/inscripciones`)
Cada capitán inscribe su propio equipo con un `jugadorIds` de tamaño `tamanoEquipo` (`1`). *(Si un capitán intenta inscribir el equipo del otro capitán, Express responde `403` — protección anti-IDOR).*

- **macOS / Linux:**
  ```bash
  curl -X POST "http://localhost:3000/torneos/$TORNEO_ID/inscripciones" \
    -H "Authorization: Bearer $TOKEN_CAP" \
    -H "Idempotency-Key: guia-insc-1" \
    -H "Content-Type: application/json" \
    -d "{\"equipoId\":\"$EQUIPO1_ID\",\"jugadorIds\":[\"$JUGADOR_ID\"]}"

  curl -X POST "http://localhost:3000/torneos/$TORNEO_ID/inscripciones" \
    -H "Authorization: Bearer $TOKEN_CAP2" \
    -H "Idempotency-Key: guia-insc-2" \
    -H "Content-Type: application/json" \
    -d "{\"equipoId\":\"$EQUIPO2_ID\",\"jugadorIds\":[\"$CAPITAN2_ID\"]}"
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/torneos/$TORNEO_ID/inscripciones" `
    -Headers @{ Authorization = "Bearer $TOKEN_CAP"; "Idempotency-Key" = "guia-insc-1" } `
    -ContentType "application/json" -Body "{`"equipoId`":`"$EQUIPO1_ID`",`"jugadorIds`":[`"$JUGADOR_ID`"]}"

  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/torneos/$TORNEO_ID/inscripciones" `
    -Headers @{ Authorization = "Bearer $TOKEN_CAP2"; "Idempotency-Key" = "guia-insc-2" } `
    -ContentType "application/json" -Body "{`"equipoId`":`"$EQUIPO2_ID`",`"jugadorIds`":[`"$CAPITAN2_ID`"]}"
  ```

### 4.5 Confirmar Check-in (`POST /torneos/:id/checkin`)
- **macOS / Linux:**
  ```bash
  curl -X POST "http://localhost:3000/torneos/$TORNEO_ID/checkin" \
    -H "Authorization: Bearer $TOKEN_CAP" \
    -H "Idempotency-Key: guia-ck-1" \
    -H "Content-Type: application/json" \
    -d "{\"equipoId\":\"$EQUIPO1_ID\"}"

  curl -X POST "http://localhost:3000/torneos/$TORNEO_ID/checkin" \
    -H "Authorization: Bearer $TOKEN_CAP2" \
    -H "Idempotency-Key: guia-ck-2" \
    -H "Content-Type: application/json" \
    -d "{\"equipoId\":\"$EQUIPO2_ID\"}"
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/torneos/$TORNEO_ID/checkin" `
    -Headers @{ Authorization = "Bearer $TOKEN_CAP"; "Idempotency-Key" = "guia-ck-1" } `
    -ContentType "application/json" -Body "{`"equipoId`":`"$EQUIPO1_ID`"}"

  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/torneos/$TORNEO_ID/checkin" `
    -Headers @{ Authorization = "Bearer $TOKEN_CAP2"; "Idempotency-Key" = "guia-ck-2" } `
    -ContentType "application/json" -Body "{`"equipoId`":`"$EQUIPO2_ID`"}"
  ```

### 4.6 Cerrar Check-in y Armar la Llave (`POST /torneos/:id/llave`, rol `ORGANIZADOR`)
- **macOS / Linux:**
  ```bash
  LLAVE_JSON=$(curl -s -X POST "http://localhost:3000/torneos/$TORNEO_ID/llave" \
    -H "Authorization: Bearer $TOKEN_ORG" \
    -H "Idempotency-Key: guia-llave-1")
  echo "$LLAVE_JSON"
  PARTIDO_ID=$(echo "$LLAVE_JSON" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log(d.partidos[0].id)")
  ```
- **Windows (PowerShell):**
  ```powershell
  $llave = Invoke-RestMethod -Method Post -Uri "http://localhost:3000/torneos/$TORNEO_ID/llave" `
    -Headers @{ Authorization = "Bearer $TOKEN_ORG"; "Idempotency-Key" = "guia-llave-1" }
  $llave | ConvertTo-Json -Depth 5
  $PARTIDO_ID = $llave.partidos[0].id
  ```

### 4.7 Ver la Llave Pública sin autenticación (`GET /torneos/:id/llave-publica`) y la Agenda del Jugador (`GET /jugadores/me/agenda`)
- **macOS / Linux:**
  ```bash
  curl "http://localhost:3000/torneos/$TORNEO_ID/llave-publica"
  curl http://localhost:3000/jugadores/me/agenda -H "Authorization: Bearer $TOKEN_JUG"
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod "http://localhost:3000/torneos/$TORNEO_ID/llave-publica" | ConvertTo-Json -Depth 5
  Invoke-RestMethod http://localhost:3000/jugadores/me/agenda -Headers @{ Authorization = "Bearer $TOKEN_JUG" }
  ```
*(Comprobá que `/llave-publica` no expone emails, hashes, `capitanId` ni URLs de evidencias privadas, y que `/jugadores/me/agenda` muestra el partido pendiente del jugador).*

---

## Ejercicio 5 — Doble Reporte, Disputa, Resolución Arbitral y Anulación en Cascada (`/partidos`)

Mirá en la respuesta del paso **4.6** qué equipo quedó como `equipoAId` y cuál como `equipoBId` (el sorteo es determinista por `semillaSorteo`).

### 5.1 Reporte contradictorio de ambos capitanes → Partido pasa a `EN_DISPUTA` (`POST /partidos/:id/reportes`)
- **Capitán 1 reporta `GANA_A` (con URL de captura):**
  - **macOS / Linux:**
    ```bash
    curl -X POST "http://localhost:3000/partidos/$PARTIDO_ID/reportes" \
      -H "Authorization: Bearer $TOKEN_CAP" \
      -H "Idempotency-Key: guia-rep-1" \
      -H "Content-Type: application/json" \
      -d "{\"equipoId\":\"$EQUIPO1_ID\",\"resultado\":\"GANA_A\",\"evidenciaUrl\":\"https://capturas.test/equipo1.png\"}"
    ```
  - **Windows (PowerShell):**
    ```powershell
    Invoke-RestMethod -Method Post -Uri "http://localhost:3000/partidos/$PARTIDO_ID/reportes" `
      -Headers @{ Authorization = "Bearer $TOKEN_CAP"; "Idempotency-Key" = "guia-rep-1" } `
      -ContentType "application/json" `
      -Body "{`"equipoId`":`"$EQUIPO1_ID`",`"resultado`":`"GANA_A`",`"evidenciaUrl`":`"https://capturas.test/equipo1.png`"}"
    ```
- **Capitán 2 reporta `GANA_B` (contradice al anterior → el partido queda `EN_DISPUTA`):**
  - **macOS / Linux:**
    ```bash
    curl -X POST "http://localhost:3000/partidos/$PARTIDO_ID/reportes" \
      -H "Authorization: Bearer $TOKEN_CAP2" \
      -H "Idempotency-Key: guia-rep-2" \
      -H "Content-Type: application/json" \
      -d "{\"equipoId\":\"$EQUIPO2_ID\",\"resultado\":\"GANA_B\",\"evidenciaUrl\":\"https://capturas.test/equipo2.png\"}"
    ```
  - **Windows (PowerShell):**
    ```powershell
    Invoke-RestMethod -Method Post -Uri "http://localhost:3000/partidos/$PARTIDO_ID/reportes" `
      -Headers @{ Authorization = "Bearer $TOKEN_CAP2"; "Idempotency-Key" = "guia-rep-2" } `
      -ContentType "application/json" `
      -Body "{`"equipoId`":`"$EQUIPO2_ID`",`"resultado`":`"GANA_B`",`"evidenciaUrl`":`"https://capturas.test/equipo2.png`"}"
    ```
*(Nota: si ambos reportaran lo mismo, por ejemplo ambos `GANA_A`, el partido pasaría automáticamente a `CONFIRMADO` sin necesitar árbitro).*

### 5.2 Resolver la disputa como `ARBITRO` (`POST /partidos/:id/resolver-disputa`)
- **macOS / Linux:**
  ```bash
  curl -X POST "http://localhost:3000/partidos/$PARTIDO_ID/resolver-disputa" \
    -H "Authorization: Bearer $TOKEN_ARB" \
    -H "Idempotency-Key: guia-disp-1" \
    -H "Content-Type: application/json" \
    -d "{\"ganadorId\":\"$EQUIPO1_ID\",\"motivo\":\"Evidencia del equipo 1 verificada correctamente\"}"
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/partidos/$PARTIDO_ID/resolver-disputa" `
    -Headers @{ Authorization = "Bearer $TOKEN_ARB"; "Idempotency-Key" = "guia-disp-1" } `
    -ContentType "application/json" `
    -Body "{`"ganadorId`":`"$EQUIPO1_ID`",`"motivo`":`"Evidencia del equipo 1 verificada correctamente`"}"
  ```
- **Resultado esperado (`200 OK`):** partido `CONFIRMADO`, ganador asignado y fallo guardado en `auditoria_arbitral`.

### 5.3 Anular un partido confirmado con reversión en cascada (`POST /partidos/:id/anular`, rol `ARBITRO`)
Podés elegir `resolucion: "REJUGAR"` (vuelve el partido a `EN_JUEGO` y limpia rondas siguientes) o `resolucion: "VICTORIA_ADMINISTRATIVA"` (asigna un `ganadorId` nuevo):

- **macOS / Linux:**
  ```bash
  curl -X POST "http://localhost:3000/partidos/$PARTIDO_ID/anular" \
    -H "Authorization: Bearer $TOKEN_ARB" \
    -H "Idempotency-Key: guia-anular-1" \
    -H "Content-Type: application/json" \
    -d '{"resolucion":"REJUGAR","motivo":"Error administrativo en el mapa jugado"}'
  ```
- **Windows (PowerShell):**
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://localhost:3000/partidos/$PARTIDO_ID/anular" `
    -Headers @{ Authorization = "Bearer $TOKEN_ARB"; "Idempotency-Key" = "guia-anular-1" } `
    -ContentType "application/json" `
    -Body '{"resolucion":"REJUGAR","motivo":"Error administrativo en el mapa jugado"}'
  ```

---

## Ejercicio 6 — Rendimiento: Llave de 1024 Participantes y ELO (`worker` vs `ingenuo`)

Ejecutá la simulación pesada como `ORGANIZADOR` en ambos modos y compará `eventLoopLagMs` en `GET /health`:

- **Modo óptimo (`worker_threads`, no bloquea el Event Loop):**
  ```bash
  curl -X POST http://localhost:3000/torneos/simulacion-masiva \
    -H "Authorization: Bearer $TOKEN_ORG" \
    -H "Content-Type: application/json" \
    -d '{"modo":"worker","cantidadEquipos":1024,"cantidadJugadoresElo":5000,"rondasHistoricas":120}'
  ```
- **Modo ingenuo (bloquea el hilo principal):**
  ```bash
  curl -X POST http://localhost:3000/torneos/simulacion-masiva \
    -H "Authorization: Bearer $TOKEN_ORG" \
    -H "Content-Type: application/json" \
    -d '{"modo":"ingenuo","cantidadEquipos":1024,"cantidadJugadoresElo":5000,"rondasHistoricas":120}'
  ```
Luego consultá `GET http://localhost:3000/health` para ver la diferencia en `eventLoopLagMs.maxMs` (los resultados completos de 3 corridas están en [`docs/mediciones.md`](./mediciones.md)).

---

## Ejercicio 7 — Pruebas de Seguridad en Vivo (`401`, `403`, `400`, `422`, `429`)

1. **Sin token (`401`):**
   ```bash
   curl -i -X POST http://localhost:3000/equipos -H "Content-Type: application/json" -d '{"nombre":"Sin Token"}'
   ```
2. **Rol insuficiente (`403`) — Capitán intentando crear torneo:**
   ```bash
   curl -i -X POST http://localhost:3000/torneos -H "Authorization: Bearer $TOKEN_CAP" -H "Content-Type: application/json" -d '{}'
   ```
3. **Mass Assignment / campo no declarado (`400`):**
   ```bash
   curl -i -X POST http://localhost:3000/equipos -H "Authorization: Bearer $TOKEN_CAP" -H "Content-Type: application/json" -d '{"nombre":"HackTeam","rol":"ORGANIZADOR"}'
   ```
4. **Prototype Pollution (`400`):**
   ```bash
   curl -i -X POST http://localhost:3000/equipos -H "Authorization: Bearer $TOKEN_CAP" -H "Content-Type: application/json" -d '{"nombre":"HackPP","__proto__":{"admin":true}}'
   ```
5. **Conflicto de Idempotencia (`422`) — misma clave `guia-eq-1` pero cambiando el nombre:**
   ```bash
   curl -i -X POST http://localhost:3000/equipos -H "Authorization: Bearer $TOKEN_CAP" -H "Idempotency-Key: guia-eq-1" -H "Content-Type: application/json" -d '{"nombre":"Otro Nombre"}'
   ```
6. **Rate Limiting (`429 Too Many Requests` + header `Retry-After`):** hacé 11 llamadas seguidas a `POST /auth/login` en menos de 1 minuto.

---

## Ejercicio 8 — Integración Real Express ↔ Django (Modo `http` y *Fail-Closed*)

1. Levantá el servicio de Django en `http://localhost:8000` (ver `README.md` del repo de Django).
2. En el `.env` de Express, cambiá `EXTERNAL_ADAPTER_MODE=http` y reiniciá `npm run dev`.
3. **Caso normal:** repetí una inscripción (`POST /torneos/:id/inscripciones`). Express consulta a Django en `POST http://localhost:8000/identidad/verificar` enviando `X-Service-Token` → pasa `201`.
4. **Jugador sancionado en Django:** aplicá una sanción Anticheat al jugador en Django (`POST http://localhost:8000/api/jugadores/<id>/sanciones`) y reintentá inscribirlo en Express → Express rechaza la inscripción (`422`).
5. **Prueba *Fail-Closed* (`503`):**
   - Poné el simulador de Django en `timeout` (`POST http://localhost:8000/api/estado-simulador` con `{"modo":"timeout","latenciaMs":4000}` y `Authorization: Bearer $TOKEN_ORG`).
   - Reintentá una inscripción en Express → a los `3000ms` Express corta seguro y devuelve **`503 ServicioExternoNoDisponibleError`** sin corromper la base de datos.
   - Volvé el simulador de Django a `{"modo":"normal"}`.
6. **Callback Django → Express (`POST /api/integracion/eventos`):**
   ```bash
   curl -X POST http://localhost:3000/api/integracion/eventos \
     -H "X-Service-Token: dev-internal-service-secret" \
     -H "Content-Type: application/json" \
     -d '{"tipo":"SANCION_ANTICHEAT","datos":{"jugadorId":"demo-1","accion":"APLICADA"}}'
   ```
   *(Devuelve `202 Accepted` con `{"recibido":true,"tipo":"SANCION_ANTICHEAT"}`; sin token devuelve `401`).*

---

## Ejercicio 9 — Suite de Tests Automatizados (Concurrencia, Seguridad y Dominio)

```bash
# Toda la suite completa
npm test

# Carrera 1: 50 equipos compitiendo en paralelo por 10 cupos en PostgreSQL
node --test tests/integracion/postgres-carrera-inscripciones.test.js

# Carrera 2: doble reporte simultáneo chocando con resolución arbitral
node --test tests/concurrencia/postgres-carrera-partidos.test.js

# Seguridad HTTP (IDOR, llave pública, prototype pollution, rate limit, idempotencia, worker 1024)
node --test tests/seguridad/seguridad-http.test.js

# Intento de inyección SQL contra PostgreSQL
node --test tests/seguridad/postgres-sqli.test.js

# Linter
npm run lint
```
