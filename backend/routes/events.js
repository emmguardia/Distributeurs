import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { cents, date, doneBy, now, optText, parseId, text } from '../lib/validate.js';
import { checkDoneBy, withPeople } from '../lib/people.js';
import { notifyIssue } from '../services/notify.js';

const TYPES = ['panne', 'reparation', 'entretien', 'nettoyage', 'autre'];

const body = z.object({
  machine_id: z.coerce.number().int().positive(),
  date,
  type: z.enum(TYPES),
  title: text(160).min(1),
  details: optText(2000),
  cost_cents: cents.default(0),
  status: z.enum(['ouvert', 'resolu']).default('ouvert'),
  done_by: doneBy,
});

/** Carnet des machines : pannes, réparations, entretien, datés et signés. */
export function eventsRouter(db) {
  const router = Router();

  router.get('/', (req, res) => {
    const machine = req.query.machine_id ? parseId(req.query.machine_id) : null;
    const rows = db.prepare(`SELECT e.*, m.name AS machine_name FROM machine_events e JOIN machines m ON m.id = e.machine_id
      WHERE (? IS NULL OR e.machine_id = ?) ORDER BY e.date DESC, e.id DESC LIMIT 300`).all(machine, machine);
    res.json(rows.map(withPeople));
  });

  router.post('/', (req, res) => {
    const b = body.parse(req.body);
    if (!db.prepare('SELECT 1 FROM machines WHERE id = ?').get(b.machine_id)) throw new HttpError(404, 'Machine introuvable');
    const { lastInsertRowid } = db.prepare(`INSERT INTO machine_events
      (machine_id, date, type, title, details, cost_cents, status, resolved_at, done_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(b.machine_id, b.date, b.type, b.title, b.details, b.cost_cents, b.status,
        b.status === 'resolu' ? b.date : null, checkDoneBy(db, b.done_by), now());
    if (b.type === 'panne' && b.status === 'ouvert') {
      const machine = db.prepare('SELECT name FROM machines WHERE id = ?').get(b.machine_id).name;
      notifyIssue(db, { machine, title: b.title, by: b.done_by });
    }
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  /* Marquer une panne comme réglée (avec la date et qui l'a réglée). */
  router.post('/:id/resolve', (req, res) => {
    const id = parseId(req.params.id);
    const b = z.object({ date, done_by: doneBy }).parse(req.body);
    const ev = db.prepare('SELECT * FROM machine_events WHERE id = ?').get(id);
    if (!ev) throw new HttpError(404, 'Événement introuvable');
    const people = [...new Set([...JSON.parse(ev.done_by || '[]'), ...b.done_by])];
    db.prepare("UPDATE machine_events SET status = 'resolu', resolved_at = ?, done_by = ? WHERE id = ?")
      .run(b.date, checkDoneBy(db, people), id);
    res.json({ ok: true });
  });

  router.delete('/:id', (req, res) => {
    const r = db.prepare('DELETE FROM machine_events WHERE id = ?').run(parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Événement introuvable');
    res.json({ ok: true });
  });

  return router;
}
