import { Router } from 'express';
import { z } from 'zod';
import { tx } from '../db/database.js';
import { HttpError } from '../lib/errors.js';
import { cents, date, doneBy, now, optText, parseId, qty } from '../lib/validate.js';
import { checkDoneBy, checkPayer, withPeople } from '../lib/people.js';
import { stockLevels } from '../services/stock.js';
import { forecast } from '../services/stock.js';
import { expiringLots } from '../services/alerts.js';

const purchaseBody = z.object({
  date,
  supplier: optText(120),
  note: optText(1000),
  update_prices: z.boolean().default(true),
  done_by: doneBy,
  document_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  lines: z.array(z.object({
    product_id: z.coerce.number().int().positive(),
    packs: qty,
    pack_price_cents: cents,
    extra_units: qty.default(0),    // unités à l'unité en plus des lots
    expiry_date: date.nullish().transform((v) => v || null),   // date limite (DLC/DDM)
  })).min(1).max(200),
  paid_by: z.string().trim().max(40).nullish().transform((v) => v || null),
});

const adjustBody = z.object({
  product_id: z.coerce.number().int().positive(),
  date,
  qty: z.coerce.number().int().min(-100_000).max(100_000).refine((v) => v !== 0, 'quantité non nulle'),
  reason: z.enum(['perte', 'ajustement']),
  note: optText(500),
});

const expenseBody = z.object({
  date,
  category: z.enum(['commission', 'assurance', 'abonnement_cb', 'entretien', 'transport', 'electricite', 'pret', 'materiel', 'autre']),
  amount_cents: cents,
  machine_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  note: optText(500),
  done_by: doneBy,
  paid_by: z.string().trim().max(40).nullish().transform((v) => v || null),
  document_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
});

export function stockRouter(db) {
  const router = Router();

  /* ── Achats (réassort de la réserve) ─────────────────────────────── */
  router.get('/purchases', (_req, res) => {
    res.json(db.prepare(`SELECT pu.*, COUNT(l.id) AS line_count, COALESCE(SUM(l.units), 0) AS units,
        COALESCE(SUM(l.units * l.unit_cost_cents), 0) AS total_cents
      FROM purchases pu LEFT JOIN purchase_lines l ON l.purchase_id = pu.id
      GROUP BY pu.id ORDER BY pu.date DESC, pu.id DESC LIMIT 300`).all().map(withPeople));
  });

  router.get('/purchases/:id', (req, res) => {
    const pid = parseId(req.params.id);
    const p = db.prepare('SELECT * FROM purchases WHERE id = ?').get(pid);
    if (!p) throw new HttpError(404, 'Achat introuvable');
    p.lines = db.prepare(`SELECT l.*, pr.name AS product_name FROM purchase_lines l JOIN products pr ON pr.id = l.product_id
      WHERE l.purchase_id = ?`).all(pid);
    res.json(withPeople(p));
  });

  router.post('/purchases', (req, res) => {
    const b = purchaseBody.parse(req.body);
    const people = checkDoneBy(db, b.done_by);
    const payer = checkPayer(db, b.paid_by);
    const id = tx(db, () => {
      const t = now();
      const { lastInsertRowid } = db.prepare('INSERT INTO purchases (date, supplier, note, created_by, created_at, done_by, document_id, paid_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(b.date, b.supplier, b.note, req.user.id, t, people, b.document_id, payer);
      const pid = Number(lastInsertRowid);
      for (const l of b.lines) {
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(l.product_id);
        if (!product) throw new HttpError(400, 'Produit inconnu');
        const units = l.packs * product.units_per_pack + l.extra_units;
        if (units <= 0) continue;
        const unitCost = Math.round(l.pack_price_cents / product.units_per_pack);
        db.prepare('INSERT INTO purchase_lines (purchase_id, product_id, packs, units, unit_cost_cents, expiry_date) VALUES (?, ?, ?, ?, ?, ?)')
          .run(pid, l.product_id, l.packs, units, unitCost, l.expiry_date);
        db.prepare(`INSERT INTO stock_moves (product_id, date, qty, reason, ref_type, ref_id, unit_cost_cents, note, created_at)
          VALUES (?, ?, ?, 'achat', 'purchase', ?, ?, ?, ?)`).run(l.product_id, b.date, units, pid, unitCost, b.supplier, t);
        if (b.update_prices && l.pack_price_cents > 0) {
          db.prepare('UPDATE products SET pack_price_cents = ? WHERE id = ?').run(l.pack_price_cents, l.product_id);
        }
      }
      if (!db.prepare('SELECT COUNT(*) AS n FROM purchase_lines WHERE purchase_id = ?').get(pid).n) {
        throw new HttpError(400, 'Aucune quantité saisie');
      }
      return pid;
    });
    res.status(201).json({ id });
  });

  router.delete('/purchases/:id', (req, res) => {
    const pid = parseId(req.params.id);
    tx(db, () => {
      db.prepare("DELETE FROM stock_moves WHERE ref_type = 'purchase' AND ref_id = ?").run(pid);
      const r = db.prepare('DELETE FROM purchases WHERE id = ?').run(pid);
      if (!r.changes) throw new HttpError(404, 'Achat introuvable');
    });
    res.json({ ok: true });
  });

  /* ── Mouvements et corrections de la réserve ─────────────────────── */
  router.get('/moves', (req, res) => {
    const product = req.query.product_id ? parseId(req.query.product_id) : null;
    res.json(db.prepare(`SELECT m.*, p.name AS product_name FROM stock_moves m JOIN products p ON p.id = m.product_id
      WHERE (? IS NULL OR m.product_id = ?) ORDER BY m.date DESC, m.id DESC LIMIT 500`).all(product, product));
  });

  router.post('/adjust', (req, res) => {
    const b = adjustBody.parse(req.body);
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(b.product_id);
    if (!product) throw new HttpError(404, 'Produit introuvable');
    const qtySigned = b.reason === 'perte' ? -Math.abs(b.qty) : b.qty;
    db.prepare(`INSERT INTO stock_moves (product_id, date, qty, reason, unit_cost_cents, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(b.product_id, b.date, qtySigned, b.reason,
      Math.round(product.pack_price_cents / product.units_per_pack), b.note, now());
    res.status(201).json({ ok: true });
  });

  router.delete('/moves/:id', (req, res) => {
    const mid = parseId(req.params.id);
    const m = db.prepare('SELECT * FROM stock_moves WHERE id = ?').get(mid);
    if (!m) throw new HttpError(404, 'Mouvement introuvable');
    if (m.ref_type) throw new HttpError(409, 'Ce mouvement vient d\'un achat ou d\'un remplissage : annule celui-ci à la place');
    db.prepare('DELETE FROM stock_moves WHERE id = ?').run(mid);
    res.json({ ok: true });
  });

  /* ── Prévision de commande ───────────────────────────────────────── */
  router.get('/forecast', (req, res) => {
    const o = {};
    for (const k of ['leadDays', 'horizonDays', 'windowDays']) {
      if (req.query[k] !== undefined) o[k] = z.coerce.number().int().min(0).max(365).parse(req.query[k]);
    }
    res.json(forecast(db, o));
  });

  /*
   * ── Produits pris pour soi ──
   * Un associé se sert une canette dans la réserve (jamais dans une machine remplie) :
   * le stock baisse, on garde le compte par personne, sans dette ni perte comptée.
   */
  router.get('/personal', (_req, res) => {
    const totals = db.prepare(`SELECT taken_by AS person, SUM(-qty) AS units, SUM(-qty * unit_cost_cents) AS value_cents
      FROM stock_moves WHERE reason = 'perso' GROUP BY taken_by`).all();
    const recent = db.prepare(`SELECT m.id, m.date, m.taken_by, -m.qty AS units, p.name AS product_name, p.image
      FROM stock_moves m JOIN products p ON p.id = m.product_id WHERE m.reason = 'perso' ORDER BY m.date DESC, m.id DESC LIMIT 30`).all();
    res.json({ totals, recent });
  });

  router.post('/personal', (req, res) => {
    const b = z.object({
      product_id: z.coerce.number().int().positive(), person: z.string().trim().min(1).max(40),
      qty: z.coerce.number().int().min(1).max(50).default(1), date,
    }).parse(req.body);
    checkPayer(db, b.person);
    const p = stockLevels(db).find((x) => x.id === b.product_id);
    if (!p) throw new HttpError(404, 'Produit introuvable');
    if (p.reserve < b.qty) throw new HttpError(400, `Il n'en reste que ${Math.max(0, p.reserve)} dans la réserve (on ne prend pas dans les machines)`);
    db.prepare(`INSERT INTO stock_moves (product_id, date, qty, reason, unit_cost_cents, note, taken_by, created_at)
      VALUES (?, ?, ?, 'perso', ?, ?, ?, ?)`).run(b.product_id, b.date, -b.qty, p.unit_cost_cents, `Pris par ${b.person}`, b.person, now());
    res.status(201).json({ ok: true });
  });

  /* ── Dates limites : tous les lots encore en stock qui ont une date ─ */
  router.get('/expiry', (_req, res) => res.json(expiringLots(db, 3650)));

  /* ── Dépenses ────────────────────────────────────────────────────── */
  router.get('/expenses', (_req, res) => {
    res.json(db.prepare(`SELECT e.*, m.name AS machine_name FROM expenses e LEFT JOIN machines m ON m.id = e.machine_id
      ORDER BY e.date DESC, e.id DESC LIMIT 500`).all().map(withPeople));
  });

  router.post('/expenses', (req, res) => {
    const b = expenseBody.parse(req.body);
    const { lastInsertRowid } = db.prepare(`INSERT INTO expenses (date, category, amount_cents, machine_id, note, created_at, done_by, document_id, paid_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(b.date, b.category, b.amount_cents, b.machine_id, b.note, now(), checkDoneBy(db, b.done_by), b.document_id, checkPayer(db, b.paid_by));
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  router.delete('/expenses/:id', (req, res) => {
    const r = db.prepare('DELETE FROM expenses WHERE id = ?').run(parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Dépense introuvable');
    res.json({ ok: true });
  });

  return router;
}
