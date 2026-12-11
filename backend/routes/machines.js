import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db/database.js';
import { HttpError } from '../lib/errors.js';
import { cents, date, doneBy, now, optText, parseId, qty, text } from '../lib/validate.js';
import { checkDoneBy } from '../lib/people.js';
import { cashFloat } from '../services/alerts.js';

const body = z.object({
  name: text(120).min(1),
  type: z.enum(['snack', 'boisson', 'cafe', 'mixte']),
  location: optText(160),
  status: z.enum(['active', 'stock', 'panne']),
  purchase_price_cents: cents,
  purchase_date: date.nullish().transform((v) => v || null),
  card_reader: z.boolean(),
  notes: optText(1000),
  model: z.string().regex(/^[a-z0-9-]{1,60}$/).nullish().transform((v) => v || null),
});

const slotsBody = z.object({
  slots: z.array(z.object({
    id: z.coerce.number().int().positive().nullish(),
    code: text(12).min(1),
    product_id: z.coerce.number().int().positive().nullish(),
    capacity: qty,
  })).max(120),
});

export function machineDetail(db, mid) {
  const m = db.prepare('SELECT * FROM machines WHERE id = ?').get(mid);
  if (!m) return null;
  m.slots = db.prepare(`SELECT s.*, p.name AS product_name, p.image AS product_image, p.sale_price_cents
    FROM slots s LEFT JOIN products p ON p.id = s.product_id
    WHERE s.machine_id = ? ORDER BY s.position, s.code`).all(mid);
  m.last_refill = db.prepare('SELECT id, date FROM refills WHERE machine_id = ? ORDER BY date DESC, id DESC LIMIT 1').get(mid) || null;
  return m;
}

export function machinesRouter(db) {
  const router = Router();

  router.get('/', (_req, res) => {
    const list = db.prepare(`SELECT m.*,
        (SELECT COUNT(*) FROM slots s WHERE s.machine_id = m.id) AS slot_count,
        (SELECT COALESCE(SUM(quantity), 0) FROM slots s WHERE s.machine_id = m.id) AS units,
        (SELECT COALESCE(SUM(capacity), 0) FROM slots s WHERE s.machine_id = m.id) AS capacity,
        (SELECT MAX(date) FROM refills r WHERE r.machine_id = m.id) AS last_refill,
        (SELECT COUNT(*) FROM machine_events e WHERE e.machine_id = m.id AND e.status = 'ouvert') AS open_issues
      FROM machines m ORDER BY m.status = 'active' DESC, m.name`).all();
    res.json(list);
  });

  router.get('/:id', (req, res) => {
    const m = machineDetail(db, parseId(req.params.id));
    if (!m) throw new HttpError(404, 'Machine introuvable');
    res.json(m);
  });

  router.post('/', (req, res) => {
    const m = body.parse(req.body);
    const { lastInsertRowid } = db.prepare(`INSERT INTO machines
      (name, type, location, status, purchase_price_cents, purchase_date, card_reader, notes, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(m.name, m.type, m.location, m.status, m.purchase_price_cents, m.purchase_date, m.card_reader ? 1 : 0, m.notes, m.model, now());
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  router.put('/:id', (req, res) => {
    const mid = parseId(req.params.id);
    const m = body.parse(req.body);
    const r = db.prepare(`UPDATE machines SET name = ?, type = ?, location = ?, status = ?, purchase_price_cents = ?,
      purchase_date = ?, card_reader = ?, notes = ?, model = ? WHERE id = ?`)
      .run(m.name, m.type, m.location, m.status, m.purchase_price_cents, m.purchase_date, m.card_reader ? 1 : 0, m.notes, m.model, mid);
    if (!r.changes) throw new HttpError(404, 'Machine introuvable');
    res.json({ ok: true });
  });

  /**
   * Remplace la liste des emplacements. Les quantités ne changent que par les remplissages ;
   * un emplacement qui contient encore des produits ne peut pas être supprimé.
   */
  router.put('/:id/slots', (req, res) => {
    const mid = parseId(req.params.id);
    const { slots } = slotsBody.parse(req.body);
    if (!db.prepare('SELECT 1 FROM machines WHERE id = ?').get(mid)) throw new HttpError(404, 'Machine introuvable');
    const codes = slots.map((s) => s.code.toUpperCase());
    if (new Set(codes).size !== codes.length) throw new HttpError(400, 'Deux emplacements ont le même code');

    tx(db, () => {
      const existing = db.prepare('SELECT * FROM slots WHERE machine_id = ?').all(mid);
      const keep = new Set(slots.filter((s) => s.id).map((s) => s.id));
      for (const e of existing) {
        if (keep.has(e.id)) continue;
        if (e.quantity > 0) throw new HttpError(409, `L'emplacement ${e.code} contient encore ${e.quantity} produit(s) : vide-le par un remplissage avant de le supprimer`);
        db.prepare('DELETE FROM slots WHERE id = ?').run(e.id);
      }
      slots.forEach((s, i) => {
        const code = s.code.toUpperCase();
        if (s.id) {
          const e = existing.find((x) => x.id === s.id);
          if (!e) throw new HttpError(400, 'Emplacement inconnu');
          if (e.quantity > 0 && (s.product_id ?? null) !== e.product_id) {
            throw new HttpError(409, `L'emplacement ${e.code} contient encore des produits : vide-le avant de changer de produit`);
          }
          db.prepare('UPDATE slots SET code = ?, product_id = ?, capacity = ?, position = ? WHERE id = ?')
            .run(code, s.product_id ?? null, s.capacity, i, s.id);
        } else {
          db.prepare('INSERT INTO slots (machine_id, code, product_id, capacity, quantity, position) VALUES (?, ?, ?, ?, 0, ?)')
            .run(mid, code, s.product_id ?? null, s.capacity, i);
        }
      });
    });
    res.json(machineDetail(db, mid));
  });

  /* ── Fond de caisse du monnayeur ── */
  router.get('/:id/float', (req, res) => res.json(cashFloat(db, parseId(req.params.id))));

  router.post('/:id/float', (req, res) => {
    const mid = parseId(req.params.id);
    if (!db.prepare('SELECT 1 FROM machines WHERE id = ?').get(mid)) throw new HttpError(404, 'Machine introuvable');
    const b = z.object({
      date, kind: z.enum(['ajout', 'retrait', 'comptage']), amount_cents: cents, note: optText(300), done_by: doneBy,
    }).parse(req.body);
    const current = cashFloat(db, mid).balance;
    // Un comptage enregistre l'écart entre ce qui est compté et ce qui était attendu
    const signed = b.kind === 'ajout' ? b.amount_cents : b.kind === 'retrait' ? -b.amount_cents : b.amount_cents - current;
    if (b.kind === 'retrait' && b.amount_cents > current) throw new HttpError(400, `Il n'y a que ${(current / 100).toFixed(2).replace('.', ',')} € dans le fond de caisse`);
    db.prepare(`INSERT INTO cash_float_moves (machine_id, date, kind, amount_cents, counted_cents, note, done_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(mid, b.date, b.kind, signed, b.kind === 'comptage' ? b.amount_cents : null, b.note, checkDoneBy(db, b.done_by), now());
    res.status(201).json(cashFloat(db, mid));
  });

  router.delete('/:id/float/:moveId', (req, res) => {
    const r = db.prepare('DELETE FROM cash_float_moves WHERE id = ? AND machine_id = ?').run(parseId(req.params.moveId), parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Mouvement introuvable');
    res.json({ ok: true });
  });

  router.delete('/:id', (req, res) => {
    const mid = parseId(req.params.id);
    const n = db.prepare('SELECT COUNT(*) AS n FROM refills WHERE machine_id = ?').get(mid).n;
    if (n) throw new HttpError(409, 'Cette machine a des remplissages enregistrés : passe-la en « en stock » plutôt que de la supprimer');
    db.prepare('DELETE FROM machines WHERE id = ?').run(mid);
    res.json({ ok: true });
  });

  return router;
}
