import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

const almacenamientoCorrelacion = new AsyncLocalStorage();

export function obtenerCorrelationId() {
  const tienda = almacenamientoCorrelacion.getStore();
  return tienda?.correlationId ?? null;
}

export const logger = {
  info(mensaje, metadatos = {}) {
    const correlationId = obtenerCorrelationId();
    console.log(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        nivel: 'info',
        ...(correlationId ? { correlationId } : {}),
        mensaje,
        ...metadatos
      })
    );
  },

  error(mensaje, metadatos = {}) {
    const correlationId = obtenerCorrelationId();
    console.error(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        nivel: 'error',
        ...(correlationId ? { correlationId } : {}),
        mensaje,
        ...metadatos
      })
    );
  }
};

const PATRON_CORRELATION_ID = /^[A-Za-z0-9._-]{1,128}$/;

export function middlewareCorrelacion(req, res, next) {
  const cabeceraRecibida = req.headers['x-correlation-id'];
  const limpia = typeof cabeceraRecibida === 'string' ? cabeceraRecibida.trim() : '';
  const correlationId = PATRON_CORRELATION_ID.test(limpia) ? limpia : randomUUID();

  res.setHeader('X-Correlation-Id', correlationId);

  almacenamientoCorrelacion.run({ correlationId }, () => {
    next();
  });
}

