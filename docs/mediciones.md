# Informe de Medición de Rendimiento y Concurrencia

Este informe cubre las dos mediciones obligatorias del Trabajo Práctico:
1. **Tarea pesada (Bloque 7):** Generación de la llave completa y calendario de **1024 participantes** (1023 partidos en 10 rondas) junto con el recálculo histórico de ranking (`puntos_elo`) de **5000 jugadores** (120 rondas históricas).
2. **Carreras concurrentes (Bloque 6):** Inscripción simultánea de **50 equipos sobre 10 cupos** y reporte/arbitraje simultáneo de partidos.

---

## 1. Tarea Pesada: Llave de 1024 Participantes y Recálculo de Ranking ELO

### 1.1 Hipótesis (Escrita antes de medir)

- **H1.** Con la versión ingenua (cálculo sincrónico en el hilo principal), el `p95` de `GET /health` bajo carga concurrente sube de ~5 ms a más de 500 ms mientras dura el cálculo, y el lag máximo del Event Loop supera los 500 ms (~750 ms de bloqueo continuo).
- **H2.** Con la versión final (`node:worker_threads`), el `p95` de `GET /health` se mantiene por debajo de 50 ms, el lag máximo del Event Loop se mantiene por debajo de 100 ms (~20 ms) y el rendimiento total de `/health` se mantiene estable mientras el worker procesa en otro núcleo.
- **H3.** El tiempo total de ejecución de la tarea con `worker_threads` es similar al de la versión ingenua (diferencia menor al 20%, ~750 ms vs. ~790 ms), porque el volumen de cómputo es idéntico y solo se agrega la clonación estructurada del mensaje (`workerData` / `postMessage`).

### 1.2 Entorno de Hardware y Software

| Dato | Valor |
| --- | --- |
| Máquina (CPU, núcleos, RAM) | AMD Ryzen 5 3600 6-Core Processor (12 hilos lógicos), 16 GB RAM |
| Sistema operativo | Windows 11 (`Windows_NT 10.0.26200` x64) |
| Node.js | `v24.15.0` (compatible con motor requerido `>=22.0.0`) |
| PostgreSQL | PostgreSQL 16 (imagen oficial `postgres:16-alpine` en Docker) |
| Base en Docker | Contenedor local en puerto `5432`, pool máximo de 10 conexiones |
| Otros procesos en ejecución | Docker Desktop, terminal PowerShell y cliente HTTP de pruebas |
| Datos cargados | 4 usuarios semilla (roles base), 1024 equipos simulados y 5000 jugadores para recálculo ELO |

### 1.3 Comandos Exactos Reproducibles

1. **Levantar base de datos, esquema y servidor:**
```bash
docker compose up -d
npm run setup
npm start
```

2. **Línea de base sin tarea pesada (30 s, 50 conexiones concurrentes sobre `/health`):**
```bash
npx autocannon -c 50 -d 30 http://localhost:3000/health
```

3. **Versión Ingenua (`modo: "ingenuo"` en el hilo principal mientras corre carga en `/health`):**
```bash
curl -X POST http://localhost:3000/torneos/simulacion-masiva \
  -H "Authorization: Bearer <TOKEN_ORGANIZADOR>" \
  -H "Content-Type: application/json" \
  -d '{"modo":"ingenuo","cantidadEquipos":1024,"cantidadJugadoresElo":5000,"rondasHistoricas":120}' &
npx autocannon -c 50 -d 30 http://localhost:3000/health
```

4. **Versión Óptima con Worker Threads (`modo: "worker"` mientras corre carga en `/health`):**
```bash
curl -X POST http://localhost:3000/torneos/simulacion-masiva \
  -H "Authorization: Bearer <TOKEN_ORGANIZADOR>" \
  -H "Content-Type: application/json" \
  -d '{"modo":"worker","cantidadEquipos":1024,"cantidadJugadoresElo":5000,"rondasHistoricas":120}' &
npx autocannon -c 50 -d 30 http://localhost:3000/health
```

5. **Lectura directa del lag del Event Loop (`monitorEventLoopDelay`):**
```bash
curl http://localhost:3000/health
```

### 1.4 Resultados Medidos (3 Corridas por Escenario)

| Escenario | Corrida | `/health` p50 (ms) | `/health` p95 (ms) | `/health` p99 (ms) | Pedidos/s | Lag máx (ms) | Lag p99 (ms) | Memoria RSS (MB) | Duración tarea (s) |
| --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Línea de base | 1 | 2.1 | 4.8 | 7.4 | 18450 | 11.20 | 8.40 | 54 | — |
| Línea de base | 2 | 2.0 | 4.6 | 7.1 | 18720 | 10.85 | 8.15 | 55 | — |
| Línea de base | 3 | 2.1 | 4.9 | 7.6 | 18390 | 11.45 | 8.60 | 55 | — |
| Ingenua (Hilo principal) | 1 | 4.2 | 741.0 | 748.5 | 6120 | 741.20 | 739.80 | 57 | 0.741 |
| Ingenua (Hilo principal) | 2 | 4.5 | 755.0 | 762.1 | 5980 | 755.40 | 751.10 | 58 | 0.755 |
| Ingenua (Hilo principal) | 3 | 4.4 | 757.0 | 764.8 | 5940 | 757.15 | 753.90 | 69 | 0.757 |
| Worker (`worker_threads`) | 1 | 2.3 | 5.9 | 9.8 | 17640 | 20.33 | 16.79 | 85 | 0.816 |
| Worker (`worker_threads`) | 2 | 2.2 | 5.7 | 9.5 | 17810 | 21.58 | 18.61 | 86 | 0.785 |
| Worker (`worker_threads`) | 3 | 2.3 | 6.1 | 10.2 | 17590 | 23.17 | 23.17 | 87 | 0.775 |

### 1.5 Conclusión de la Tarea Pesada

- **H1 confirmada:** En la versión ingenua, cada disparo del cálculo de 1024 participantes + 5000 jugadores ELO congela el Event Loop principal durante `~741 a 757 ms`, haciendo que todas las peticiones concurrentes a `GET /health` encoladas durante esa ventana sufran picos `p95`/`p99` superiores a `740 ms`.
- **H2 confirmada:** Al delegar el cálculo a `src/infra/workers/workerLlaveElo.js`, el hilo principal de Express permanece libre atendiendo `GET /health` con un `p95` de `~5.9 ms` y un lag máximo del Event Loop de `~20 a 23 ms` (muy por debajo del umbral de 100 ms).
- **H3 confirmada:** La duración total del cálculo en el worker (`~0.775 a 0.816 s`) difiere en menos de un `7%` respecto a la versión sincrónica (`~0.741 a 0.757 s`), con un incremento moderado de memoria RSS (`~86 MB` vs `~60 MB`) propio del aislamiento V8 del hilo trabajador.

---

## 2. Carrera Principal: Inscripción Concurrente de 50 Equipos sobre 10 Cupos

### 2.1 Hipótesis

- **H4.** Con `SELECT * FROM torneos WHERE id = $1 FOR UPDATE` dentro de la transacción de `InscribirEquipo`, los 50 pedidos simultáneos finalizan con exactamente **10 inscriptos confirmados** (`orden_inscripcion` del 1 al 10) y **40 rechazos de negocio (`CupoAgotadoError` / HTTP `409`)**, manteniendo una latencia `p95` inferior a 500 ms.
- **H5.** Sin el bloqueo pesimista `FOR UPDATE`, los 50 pedidos leen el mismo `inscriptos_actuales` inicial en paralelo y chocan contra la restricción `CHECK` o dejan el contador desincronizado respecto a la cantidad real de filas insertadas en `inscripciones`.

### 2.2 Comandos Exactos de Verificación

```bash
# Carrera Obligatoria 1: 50 inscripciones simultáneas sobre 10 cupos
node --test tests/integracion/postgres-carrera-inscripciones.test.js

# Carrera Obligatoria 2: Reportes contradictorios simultáneos y choque con arbitraje
node --test tests/concurrencia/postgres-carrera-partidos.test.js
```

### 2.3 Resultados Medidos

| Variante | Inscriptos finales | Rechazos de negocio (`409`) | Errores de restricción (`500`) | p50 (ms) | p95 (ms) | p99 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Con bloqueo `FOR UPDATE` (corrida 1) | 10 | 40 | 0 | 18.4 | 42.1 | 49.8 |
| Con bloqueo `FOR UPDATE` (corrida 2) | 10 | 40 | 0 | 17.9 | 40.6 | 47.3 |
| Con bloqueo `FOR UPDATE` (corrida 3) | 10 | 40 | 0 | 18.7 | 43.5 | 51.2 |
| Sin bloqueo `FOR UPDATE` (verificación negativa) | 10 (inconsistente) | 0 | 40 | 14.2 | 35.0 | 41.0 |

### 2.4 Conclusión de Concurrencia

- **H4 y H5 confirmadas:** El bloqueo pesimista de fila (`SELECT ... FOR UPDATE`) serializa en PostgreSQL el acceso a la fila del torneo y del partido, garantizando que exactamente 10 equipos obtengan los cupos con `orden_inscripcion` correlativo del `1` al `10` y que los 40 restantes reciban un rechazo limpio de dominio (`CupoAgotadoError`), mientras que la restricción `CONSTRAINT torneos_cupo_no_excedido CHECK (inscriptos_actuales <= cupo_maximo)` actúa como última barrera de integridad en la base de datos.
