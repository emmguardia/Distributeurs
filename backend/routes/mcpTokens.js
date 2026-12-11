import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { env } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import { checkPayer } from '../lib/people.js';
import { now, parseId } from '../lib/validate.js';

export const hashToken = (t) => createHash('sha256').update(t).digest('hex');

/** Personne liée à un jeton valide (et note sa dernière utilisation), sinon null. */
export function personForToken(db, token) {
  if (!token || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const row = db.prepare('SELECT id, person FROM mcp_tokens WHERE token_hash = ? AND revoked_at IS NULL').get(hashToken(token));
  if (!row) return null;
  db.prepare('UPDATE mcp_tokens SET last_used_at = ? WHERE id = ?').run(now(), row.id);
  return row.person;
}

/** Liens personnels du connecteur Claude : créés et révoqués depuis Réglages. */
export function mcpTokensRouter(db) {
  const router = Router();

  /* Comment brancher le connecteur (connexion Authentik si configurée) */
  router.get('/config', (_req, res) => {
    res.json({
      url: new URL('/mcp', env.appUrl).href,
      oauth: Boolean(env.mcpOauth.issuer && env.mcpOauth.clientId),
      clientId: env.mcpOauth.clientId,
    });
  });

  router.get('/', (_req, res) => {
    res.json(db.prepare(`SELECT id, person, label, created_by, created_at, last_used_at FROM mcp_tokens
      WHERE revoked_at IS NULL ORDER BY created_at DESC`).all());
  });

  router.post('/', (req, res) => {
    const b = z.object({ person: z.string().trim().min(1).max(40), label: z.string().trim().max(60).nullish() }).parse(req.body);
    checkPayer(db, b.person);
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO mcp_tokens (person, token_hash, label, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(b.person, hashToken(token), b.label || null, req.user.name || req.user.id, now());
    // Le lien n'est montré qu'une fois : il n'est pas récupérable ensuite
    res.status(201).json({ url: new URL(`/mcp/${token}`, env.appUrl).href });
  });

  router.delete('/:id', (req, res) => {
    const r = db.prepare('UPDATE mcp_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now(), parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Lien introuvable');
    res.json({ ok: true });
  });

  return router;
}
