export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(err, _req, res, _next) {
  if (err?.name === 'ZodError') {
    const first = err.issues?.[0];
    const where = first?.path?.join('.') || 'données';
    return res.status(400).json({ error: `Champ invalide (${where}) : ${first?.message || 'valeur incorrecte'}` });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON invalide' });
  console.error('[erreur]', err);
  res.status(500).json({ error: 'Erreur interne' });
}

/** Express 5 transmet déjà les rejets de promesses ; ce raccourci garde les routes lisibles. */
export const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
