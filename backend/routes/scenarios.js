import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { imageName, now, parseId, text } from '../lib/validate.js';
import { defaultScenario } from '../../shared/defaultScenario.js';

const finite = z.coerce.number().finite();
const scenarioData = z.object({
  params: z.record(z.string().regex(/^[A-Za-z]{1,40}$/, 'nom de paramètre invalide'), finite)
    .refine((o) => Object.keys(o).length <= 60, 'trop de paramètres'),
  machines: z.array(z.object({
    id: text(40).min(1),
    name: text(120).min(1),
    prixAchat: finite.min(0),
    loyerMois: finite.min(0),
    ventesParJour: finite.min(0),
    lecteurAAcheter: z.boolean(),
    model: z.string().regex(/^[a-z0-9-]{1,60}$/).optional(),
  })).max(30),
  products: z.array(z.object({
    id: text(40).min(1),
    machineId: text(40),
    name: text(120).min(1),
    actif: z.boolean(),
    prixVente: finite.min(0),
    prixLot: finite.min(0),
    unitesLot: finite.min(1),
    poids: finite.min(0),
    image: imageName.optional(),
  })).max(500),
});
const body = z.object({ name: text(80).min(1), data: scenarioData });

const row = (r) => r && { ...r, data: JSON.parse(r.data), is_reference: Boolean(r.is_reference) };

export function scenariosRouter(db) {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json(db.prepare('SELECT * FROM scenarios ORDER BY is_reference DESC, updated_at DESC').all().map(row));
  });

  router.get('/default', (_req, res) => res.json(defaultScenario()));

  router.post('/', (req, res) => {
    const { name, data } = body.parse(req.body);
    const t = now();
    const { lastInsertRowid } = db.prepare('INSERT INTO scenarios (name, data, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(name, JSON.stringify(data), t, t);
    res.status(201).json(row(db.prepare('SELECT * FROM scenarios WHERE id = ?').get(lastInsertRowid)));
  });

  router.put('/:id', (req, res) => {
    const sid = parseId(req.params.id);
    const { name, data } = body.parse(req.body);
    const r = db.prepare('UPDATE scenarios SET name = ?, data = ?, updated_at = ? WHERE id = ?').run(name, JSON.stringify(data), now(), sid);
    if (!r.changes) throw new HttpError(404, 'Scénario introuvable');
    res.json(row(db.prepare('SELECT * FROM scenarios WHERE id = ?').get(sid)));
  });

  /* Le scénario de référence sert de point de comparaison au tableau de bord. */
  router.post('/:id/reference', (req, res) => {
    const sid = parseId(req.params.id);
    if (!db.prepare('SELECT 1 FROM scenarios WHERE id = ?').get(sid)) throw new HttpError(404, 'Scénario introuvable');
    db.exec('UPDATE scenarios SET is_reference = 0');
    db.prepare('UPDATE scenarios SET is_reference = 1 WHERE id = ?').run(sid);
    res.json({ ok: true });
  });

  router.delete('/:id', (req, res) => {
    const sid = parseId(req.params.id);
    if (db.prepare('SELECT COUNT(*) AS n FROM scenarios').get().n <= 1) throw new HttpError(400, 'Garde au moins un scénario');
    db.prepare('DELETE FROM scenarios WHERE id = ?').run(sid);
    // Toujours garder un scénario de référence pour le tableau de bord
    if (!db.prepare('SELECT 1 FROM scenarios WHERE is_reference = 1').get()) {
      db.prepare('UPDATE scenarios SET is_reference = 1 WHERE id = (SELECT id FROM scenarios ORDER BY updated_at DESC LIMIT 1)').run();
    }
    res.json({ ok: true });
  });

  return router;
}
