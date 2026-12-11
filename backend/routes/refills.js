import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db/database.js';
import { HttpError } from '../lib/errors.js';
import { cents, date, doneBy, now, optText, parseId, qty } from '../lib/validate.js';
import { checkDoneBy, withPeople } from '../lib/people.js';

const body = z.object({
  machine_id: z.coerce.number().int().positive(),
  date,
  cash_cents: cents.nullish().transform((v) => v ?? null),
  card_cents: cents.nullish().transform((v) => v ?? null),
  note: optText(1000),
  done_by: doneBy,
  lines: z.array(z.object({
    slot_id: z.coerce.number().int().positive(),
    counted_qty: qty,
    removed: qty.default(0),
    added: qty.default(0),
  })).min(1).max(120),
});

/**
 * Une visite de remplissage :
 *  - on compte ce qui reste dans chaque emplacement → ventes = laissé la dernière fois − compté ;
 *  - on retire les produits abîmés ou périmés (pertes) ;
 *  - on ajoute des produits pris dans la réserve (mouvement de stock négatif).
 */
export function refillsRouter(db) {
  const router = Router();

  router.get('/', (req, res) => {
    const machine = req.query.machine_id ? parseId(req.query.machine_id) : null;
    const rows = db.prepare(`
      SELECT r.*, m.name AS machine_name,
        COALESCE(SUM(l.sold), 0) AS sold,
        COALESCE(SUM(l.added), 0) AS added,
        COALESCE(SUM(l.removed), 0) AS removed,
        COALESCE(SUM(l.sold * l.unit_price_cents), 0) AS revenue_cents,
        COALESCE(SUM(l.sold * l.unit_cost_cents), 0) AS cost_cents
      FROM refills r JOIN machines m ON m.id = r.machine_id
      LEFT JOIN refill_lines l ON l.refill_id = r.id
      WHERE (? IS NULL OR r.machine_id = ?)
      GROUP BY r.id ORDER BY r.date DESC, r.id DESC LIMIT 300`).all(machine, machine);
    res.json(rows.map(withPeople));
  });

  router.get('/:id', (req, res) => {
    const rid = parseId(req.params.id);
    const r = db.prepare('SELECT r.*, m.name AS machine_name FROM refills r JOIN machines m ON m.id = r.machine_id WHERE r.id = ?').get(rid);
    if (!r) throw new HttpError(404, 'Remplissage introuvable');
    r.lines = db.prepare(`SELECT l.*, p.name AS product_name, p.image AS product_image FROM refill_lines l LEFT JOIN products p ON p.id = l.product_id
      WHERE l.refill_id = ? ORDER BY l.id`).all(rid);
    res.json(withPeople(r));
  });

  router.post('/', (req, res) => {
    const b = body.parse(req.body);
    const machine = db.prepare('SELECT * FROM machines WHERE id = ?').get(b.machine_id);
    if (!machine) throw new HttpError(404, 'Machine introuvable');
    const last = db.prepare('SELECT MAX(date) AS d FROM refills WHERE machine_id = ?').get(b.machine_id).d;
    // Un jour de marge pour le décalage horaire ; une date future bloquerait les remplissages suivants.
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    if (b.date > tomorrow) throw new HttpError(400, 'La date du remplissage ne peut pas être dans le futur');
    if (last && b.date < last) throw new HttpError(400, `Un remplissage plus récent existe déjà (${last}) : la date doit être postérieure`);

    const people = checkDoneBy(db, b.done_by);
    const refillId = tx(db, () => {
      const t = now();
      const { lastInsertRowid } = db.prepare(`INSERT INTO refills (machine_id, date, cash_cents, card_cents, note, created_by, created_at, done_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(b.machine_id, b.date, b.cash_cents, b.card_cents, b.note, req.user.id, t, people);
      const rid = Number(lastInsertRowid);
      const seen = new Set();
      for (const line of b.lines) {
        if (seen.has(line.slot_id)) throw new HttpError(400, 'Emplacement en double');
        seen.add(line.slot_id);
        const slot = db.prepare(`SELECT s.*, p.sale_price_cents, p.pack_price_cents, p.units_per_pack
          FROM slots s LEFT JOIN products p ON p.id = s.product_id WHERE s.id = ? AND s.machine_id = ?`).get(line.slot_id, b.machine_id);
        if (!slot) throw new HttpError(400, 'Emplacement inconnu pour cette machine');
        if (line.counted_qty > slot.quantity) {
          throw new HttpError(400, `${slot.code} : ${line.counted_qty} compté(s) alors qu'il en restait ${slot.quantity} — vérifie le comptage`);
        }
        if (line.removed > line.counted_qty) throw new HttpError(400, `${slot.code} : impossible de retirer plus que ce qui a été compté`);
        if ((line.added > 0) && !slot.product_id) throw new HttpError(400, `${slot.code} : aucun produit associé à cet emplacement`);
        const after = line.counted_qty - line.removed + line.added;
        if (after > slot.capacity && slot.capacity > 0) {
          throw new HttpError(400, `${slot.code} : ${after} produits dépassent la capacité (${slot.capacity})`);
        }
        const sold = slot.quantity - line.counted_qty;
        const unitCost = slot.product_id ? Math.round(slot.pack_price_cents / slot.units_per_pack) : 0;
        db.prepare(`INSERT INTO refill_lines (refill_id, slot_id, slot_code, product_id, previous_qty, counted_qty, sold, removed, added, unit_price_cents, unit_cost_cents)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(rid, slot.id, slot.code, slot.product_id, slot.quantity, line.counted_qty, sold, line.removed, line.added, slot.sale_price_cents ?? 0, unitCost);
        db.prepare('UPDATE slots SET quantity = ? WHERE id = ?').run(after, slot.id);
        if (line.added > 0) {
          db.prepare(`INSERT INTO stock_moves (product_id, date, qty, reason, ref_type, ref_id, unit_cost_cents, note, created_at)
            VALUES (?, ?, ?, 'remplissage', 'refill', ?, ?, ?, ?)`)
            .run(slot.product_id, b.date, -line.added, rid, unitCost, `${machine.name} ${slot.code}`, t);
        }
      }
      return rid;
    });
    res.status(201).json({ id: refillId });
  });

  /* Annulation : seulement le dernier remplissage de la machine, pour garder les quantités justes. */
  router.delete('/:id', (req, res) => {
    const rid = parseId(req.params.id);
    const r = db.prepare('SELECT * FROM refills WHERE id = ?').get(rid);
    if (!r) throw new HttpError(404, 'Remplissage introuvable');
    const latest = db.prepare('SELECT id FROM refills WHERE machine_id = ? ORDER BY date DESC, id DESC LIMIT 1').get(r.machine_id);
    if (latest.id !== rid) throw new HttpError(409, 'Seul le dernier remplissage de cette machine peut être annulé');
    tx(db, () => {
      for (const l of db.prepare('SELECT * FROM refill_lines WHERE refill_id = ?').all(rid)) {
        if (l.slot_id) db.prepare('UPDATE slots SET quantity = ? WHERE id = ?').run(l.previous_qty, l.slot_id);
      }
      db.prepare("DELETE FROM stock_moves WHERE ref_type = 'refill' AND ref_id = ?").run(rid);
      db.prepare('DELETE FROM refills WHERE id = ?').run(rid);
    });
    res.json({ ok: true });
  });

  return router;
}
