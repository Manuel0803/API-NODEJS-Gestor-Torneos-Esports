import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { crearDependencias } from '../../src/composicion.js';
import { crearApp } from '../../src/infra/http/app.js';
import { firmarToken } from '../../src/infra/http/middlewares/autenticacion.js';
import { RelojFijo } from '../../src/infra/memoria/RelojFijo.js';

const JWT_SECRET = 'clave-secreta-regresion-auditoria-2026';

describe('Regresion HTTP: POST /torneos/:id/llave, idempotencia concurrente y correlacion', () => {
  it('POST /torneos/:id/llave serializa torneo y partidos correctamente con CerrarCheckinYArmarLlave real', async () => {
    const reloj = new RelojFijo('2026-06-01T10:00:00.000Z');
    const dependencias = crearDependencias({ usarMemoria: true, reloj });
    const app = crearApp({ jwtSecret: JWT_SECRET, dependencias });

    const orgId = randomUUID();
    const cap1Id = randomUUID();
    const cap2Id = randomUUID();
    const tokenOrg = firmarToken({ id: orgId, email: 'org@test.com', rol: 'ORGANIZADOR' }, JWT_SECRET);
    const tokenCap1 = firmarToken({ id: cap1Id, email: 'c1@test.com', rol: 'CAPITAN' }, JWT_SECRET);
    const tokenCap2 = firmarToken({ id: cap2Id, email: 'c2@test.com', rol: 'CAPITAN' }, JWT_SECRET);

    const tRes = await request(app)
      .post('/torneos')
      .set('Authorization', `Bearer ${tokenOrg}`)
      .send({
        nombre: 'Copa Regresion Llave',
        juego: 'Valorant',
        cupoMaximo: 4,
        tamanoEquipo: 1,
        semillaSorteo: 'semilla-regresion',
        fechaCierreInscripcion: '2026-06-01T11:00:00.000Z',
        inicioCheckin: '2026-06-01T11:00:00.000Z',
        finCheckin: '2026-06-01T12:00:00.000Z'
      });
    assert.equal(tRes.status, 201);
    const torneoId = tRes.body.id;

    const eq1 = await request(app).post('/equipos').set('Authorization', `Bearer ${tokenCap1}`).send({ nombre: 'Equipo Uno' });
    const eq2 = await request(app).post('/equipos').set('Authorization', `Bearer ${tokenCap2}`).send({ nombre: 'Equipo Dos' });

    await request(app)
      .post(`/torneos/${torneoId}/inscripciones`)
      .set('Authorization', `Bearer ${tokenCap1}`)
      .send({ equipoId: eq1.body.id, jugadorIds: [randomUUID()] })
      .expect(201);
    await request(app)
      .post(`/torneos/${torneoId}/inscripciones`)
      .set('Authorization', `Bearer ${tokenCap2}`)
      .send({ equipoId: eq2.body.id, jugadorIds: [randomUUID()] })
      .expect(201);

    reloj.avanzar(90 * 60 * 1000);
    await request(app).post(`/torneos/${torneoId}/checkin`).set('Authorization', `Bearer ${tokenCap1}`).send({ equipoId: eq1.body.id }).expect(200);
    await request(app).post(`/torneos/${torneoId}/checkin`).set('Authorization', `Bearer ${tokenCap2}`).send({ equipoId: eq2.body.id }).expect(200);

    reloj.avanzar(35 * 60 * 1000);
    const llaveRes = await request(app)
      .post(`/torneos/${torneoId}/llave`)
      .set('Authorization', `Bearer ${tokenOrg}`);

    assert.equal(llaveRes.status, 200);
    assert.equal(llaveRes.body.torneo.id, torneoId);
    assert.equal(llaveRes.body.torneo.estado, 'EN_CURSO');
    assert.equal(llaveRes.body.totalPartidos, 1);
    assert.equal(llaveRes.body.partidos.length, 1);
  });

  it('rechaza peticiones concurrentes con la misma Idempotency-Key sin duplicar recursos', async () => {
    const reloj = new RelojFijo('2026-06-01T10:00:00.000Z');
    const dependencias = crearDependencias({ usarMemoria: true, reloj });
    const obtenerOriginal = dependencias.unidadDeTrabajo.clavesIdempotencia.obtener.bind(
      dependencias.unidadDeTrabajo.clavesIdempotencia
    );
    dependencias.unidadDeTrabajo.clavesIdempotencia.obtener = async (usuarioId, clave) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return obtenerOriginal(usuarioId, clave);
    };
    const app = crearApp({ jwtSecret: JWT_SECRET, dependencias });

    const tokenOrg = firmarToken({ id: randomUUID(), email: 'org@test.com', rol: 'ORGANIZADOR' }, JWT_SECRET);
    const cuerpo = {
      nombre: 'Torneo Concurrente Idem',
      juego: 'Valorant',
      cupoMaximo: 4,
      tamanoEquipo: 1,
      semillaSorteo: 'semilla-idem',
      fechaCierreInscripcion: '2026-06-01T11:00:00.000Z',
      inicioCheckin: '2026-06-01T11:00:00.000Z',
      finCheckin: '2026-06-01T12:00:00.000Z'
    };

    const respuestas = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post('/torneos')
          .set('Authorization', `Bearer ${tokenOrg}`)
          .set('Idempotency-Key', 'clave-concurrente-unica')
          .send(cuerpo)
      )
    );

    const creados = respuestas.filter((r) => r.status === 201);
    const conflictos = respuestas.filter((r) => r.status === 409);
    assert.equal(creados.length, 1);
    assert.equal(conflictos.length, 4);

    const torneos = await dependencias.unidadDeTrabajo.torneos.listarTodos();
    assert.equal(torneos.length, 1);
  });

  it('guarda la clave antes de enviar la respuesta 2xx para que un reintento inmediato haga replay', async () => {
    const reloj = new RelojFijo('2026-06-01T10:00:00.000Z');
    const dependencias = crearDependencias({ usarMemoria: true, reloj });
    const guardarOriginal = dependencias.unidadDeTrabajo.clavesIdempotencia.guardar.bind(
      dependencias.unidadDeTrabajo.clavesIdempotencia
    );
    dependencias.unidadDeTrabajo.clavesIdempotencia.guardar = async (datos) => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return guardarOriginal(datos);
    };
    const app = crearApp({ jwtSecret: JWT_SECRET, dependencias });

    const tokenOrg = firmarToken({ id: randomUUID(), email: 'org@test.com', rol: 'ORGANIZADOR' }, JWT_SECRET);
    const cuerpo = {
      nombre: 'Torneo Reintento Inmediato',
      juego: 'Valorant',
      cupoMaximo: 4,
      tamanoEquipo: 1,
      semillaSorteo: 'semilla-replay',
      fechaCierreInscripcion: '2026-06-01T11:00:00.000Z',
      inicioCheckin: '2026-06-01T11:00:00.000Z',
      finCheckin: '2026-06-01T12:00:00.000Z'
    };

    const primero = await request(app)
      .post('/torneos')
      .set('Authorization', `Bearer ${tokenOrg}`)
      .set('Idempotency-Key', 'clave-reintento-inmediato')
      .send(cuerpo);
    assert.equal(primero.status, 201);

    const segundo = await request(app)
      .post('/torneos')
      .set('Authorization', `Bearer ${tokenOrg}`)
      .set('Idempotency-Key', 'clave-reintento-inmediato')
      .send(cuerpo);
    assert.equal(segundo.status, 201);
    assert.equal(segundo.headers['idempotent-replayed'], 'true');
    assert.equal(segundo.body.id, primero.body.id);

    const torneos = await dependencias.unidadDeTrabajo.torneos.listarTodos();
    assert.equal(torneos.length, 1);
  });

  it('rechaza Idempotency-Key mayor a 128 caracteres con 400 y sanitiza X-Correlation-Id invalido', async () => {
    const dependencias = crearDependencias({ usarMemoria: true });
    const app = crearApp({ jwtSecret: JWT_SECRET, dependencias });
    const tokenOrg = firmarToken({ id: randomUUID(), email: 'org@test.com', rol: 'ORGANIZADOR' }, JWT_SECRET);

    const resIdem = await request(app)
      .post('/torneos')
      .set('Authorization', `Bearer ${tokenOrg}`)
      .set('Idempotency-Key', 'x'.repeat(129))
      .send({
        nombre: 'Torneo Clave Larga',
        juego: 'Valorant',
        cupoMaximo: 4,
        tamanoEquipo: 1,
        semillaSorteo: 's',
        fechaCierreInscripcion: '2026-06-01T11:00:00.000Z',
        inicioCheckin: '2026-06-01T11:00:00.000Z',
        finCheckin: '2026-06-01T12:00:00.000Z'
      });
    assert.equal(resIdem.status, 400);

    const resCid = await request(app)
      .get('/health')
      .set('X-Correlation-Id', 'invalido con espacios!');
    assert.equal(resCid.status, 200);
    assert.match(resCid.headers['x-correlation-id'], /^[0-9a-f-]{36}$/);
  });
});
