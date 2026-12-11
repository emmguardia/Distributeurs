import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { cents, date, doneBy, now, parseId, text } from '../lib/validate.js';
import { checkDoneBy, checkPayer, parseDoneBy, withPeople } from '../lib/people.js';
import { getSettings } from '../services/settings.js';
import { commissionByMonth, partnerBalances } from '../services/alerts.js';

const METHODS = ['especes', 'cb', 'virement', 'sumup', 'stripe', 'autre'];
export const CATEGORIES = {
  recette: ['ventes', 'apport', 'remboursement', 'autre'],
  depense: ['achat_marchandises', 'commission', 'urssaf', 'assurance', 'abonnement_cb', 'entretien', 'transport', 'pret', 'materiel', 'banque', 'autre'],
};

const entryBody = z.object({
  date,
  direction: z.enum(['recette', 'depense']),
  category: text(40).min(1),
  label: text(200).min(1),
  amount_cents: cents.refine((v) => v > 0, 'montant non nul'),
  method: z.enum(METHODS),
  document_id: z.coerce.number().int().positive().nullish().transform((v) => v ?? null),
  done_by: doneBy,
  paid_by: z.string().trim().max(40).nullish().transform((v) => v || null),
  period: z.string().regex(/^\d{4}-\d{2}$/).nullish().transform((v) => v || null),
});

/**
 * Toutes les opérations, d'où qu'elles viennent :
 *  - recettes : argent relevé aux remplissages (espèces, CB) + saisies à la main ;
 *  - dépenses : achats de marchandises (registre des achats) + dépenses + saisies à la main.
 * Montants en centimes, triés par date.
 */
export function ledger(db, from = '0000-01-01', to = '9999-12-31') {
  const rows = [];
  for (const r of db.prepare(`SELECT r.*, m.name AS machine_name FROM refills r JOIN machines m ON m.id = r.machine_id
      WHERE r.date BETWEEN ? AND ? AND (COALESCE(r.cash_cents, 0) > 0 OR COALESCE(r.card_cents, 0) > 0)`).all(from, to)) {
    if (r.cash_cents > 0) rows.push({ key: `refill-cash-${r.id}`, source: 'remplissage', source_id: r.id, date: r.date, direction: 'recette', category: 'ventes', label: `Monnaie relevée · ${r.machine_name}`, amount_cents: r.cash_cents, method: 'especes', done_by: parseDoneBy(r.done_by) });
    if (r.card_cents > 0) rows.push({ key: `refill-card-${r.id}`, source: 'remplissage', source_id: r.id, date: r.date, direction: 'recette', category: 'ventes', label: `Ventes CB · ${r.machine_name}`, amount_cents: r.card_cents, method: 'cb', done_by: parseDoneBy(r.done_by) });
  }
  for (const p of db.prepare(`SELECT pu.*, COALESCE(SUM(l.units * l.unit_cost_cents), 0) AS total FROM purchases pu
      LEFT JOIN purchase_lines l ON l.purchase_id = pu.id WHERE pu.date BETWEEN ? AND ? GROUP BY pu.id`).all(from, to)) {
    rows.push({ key: `purchase-${p.id}`, source: 'achat', source_id: p.id, date: p.date, direction: 'depense', category: 'achat_marchandises', label: `Achat ${p.supplier || ''}`.trim(), amount_cents: p.total, method: 'cb', document_id: p.document_id, paid_by: p.paid_by, done_by: parseDoneBy(p.done_by) });
  }
  for (const e of db.prepare('SELECT * FROM expenses WHERE date BETWEEN ? AND ?').all(from, to)) {
    rows.push({ key: `expense-${e.id}`, source: 'depense', source_id: e.id, date: e.date, direction: 'depense', category: e.category, label: e.note || e.category, amount_cents: e.amount_cents, method: 'cb', document_id: e.document_id, paid_by: e.paid_by, done_by: parseDoneBy(e.done_by) });
  }
  for (const l of db.prepare('SELECT * FROM ledger_entries WHERE date BETWEEN ? AND ?').all(from, to)) {
    rows.push({ key: `entry-${l.id}`, source: 'saisie', source_id: l.id, ...withPeople(l) });
  }
  return rows.sort((a, b) => (a.date === b.date ? a.key.localeCompare(b.key) : a.date < b.date ? -1 : 1));
}

/* Une cellule de tableur qui commence par = + - @ serait exécutée comme une formule. */
const cell = (v) => {
  const s = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export function comptaRouter(db) {
  const router = Router();
  const range = (q) => ({
    from: q.from ? date.parse(q.from) : '0000-01-01',
    to: q.to ? date.parse(q.to) : '9999-12-31',
  });

  router.get('/', (req, res) => {
    const { from, to } = range(req.query);
    const rows = ledger(db, from, to);
    const totals = rows.reduce((t, r) => { t[r.direction] += r.amount_cents; return t; }, { recette: 0, depense: 0 });
    const s = getSettings(db);
    // Livre des recettes : base des cotisations URSSAF en micro-entreprise
    const ventes = rows.filter((r) => r.direction === 'recette' && r.category === 'ventes').reduce((t, r) => t + r.amount_cents, 0);
    res.json({
      rows, totals, solde: totals.recette - totals.depense,
      chiffreAffaires: ventes,
      cotisationsEstimees: Math.round(ventes * s.cotisationRate),
      sansJustificatif: rows.filter((r) => r.direction === 'depense' && r.source !== 'saisie' && !r.document_id).length,
      categories: CATEGORIES,
    });
  });

  router.get('/export.csv', (req, res) => {
    const { from, to } = range(req.query);
    const head = ['Date', 'Sens', 'Catégorie', 'Libellé', 'Montant (€)', 'Moyen', 'Qui', 'Origine'];
    const lines = ledger(db, from, to).map((r) => [
      r.date, r.direction === 'recette' ? 'Recette' : 'Dépense', r.category, r.label,
      ((r.direction === 'recette' ? 1 : -1) * r.amount_cents / 100).toFixed(2).replace('.', ','),
      r.method, (r.done_by || []).join(' + '), r.source,
    ].map(cell).join(';'));
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="compta-distributeurs-${from.slice(0, 4) === '0000' ? 'tout' : from}.csv"`,
    });
    res.send(`﻿${[head.join(';'), ...lines].join('\r\n')}\r\n`);
  });

  router.post('/entries', (req, res) => {
    const b = entryBody.parse(req.body);
    if (!CATEGORIES[b.direction].includes(b.category)) throw new HttpError(400, 'Catégorie inconnue');
    const { lastInsertRowid } = db.prepare(`INSERT INTO ledger_entries (date, direction, category, label, amount_cents, method, document_id, done_by, created_at, paid_by, period)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(b.date, b.direction, b.category, b.label, b.amount_cents, b.method, b.document_id, checkDoneBy(db, b.done_by), now(),
        checkPayer(db, b.paid_by), b.category === 'commission' ? (b.period || b.date.slice(0, 7)) : b.period);
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  router.delete('/entries/:id', (req, res) => {
    const r = db.prepare('DELETE FROM ledger_entries WHERE id = ?').run(parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Opération introuvable');
    res.json({ ok: true });
  });

  /* Rattacher un justificatif à un achat ou une dépense. */
  router.put('/justificatif', (req, res) => {
    const b = z.object({ source: z.enum(['achat', 'depense']), source_id: z.coerce.number().int().positive(), document_id: z.coerce.number().int().positive().nullable() }).parse(req.body);
    const table = b.source === 'achat' ? 'purchases' : 'expenses';
    const r = db.prepare(`UPDATE ${table} SET document_id = ? WHERE id = ?`).run(b.document_id, b.source_id);
    if (!r.changes) throw new HttpError(404, 'Opération introuvable');
    res.json({ ok: true });
  });

  /* ── Entre associés ── */
  router.get('/partners', (_req, res) => res.json(partnerBalances(db)));

  router.post('/transfers', (req, res) => {
    const b = z.object({
      date, from_person: text(40).min(1), to_person: text(40).min(1),
      amount_cents: cents.refine((v) => v > 0, 'montant non nul'), note: z.string().trim().max(300).nullish().transform((v) => v || null),
    }).parse(req.body);
    if (b.from_person === b.to_person) throw new HttpError(400, 'Choisis deux personnes différentes');
    checkPayer(db, b.from_person); checkPayer(db, b.to_person);
    db.prepare('INSERT INTO partner_transfers (date, from_person, to_person, amount_cents, note, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(b.date, b.from_person, b.to_person, b.amount_cents, b.note, now());
    res.status(201).json(partnerBalances(db));
  });

  router.delete('/transfers/:id', (req, res) => {
    const r = db.prepare('DELETE FROM partner_transfers WHERE id = ?').run(parseId(req.params.id));
    if (!r.changes) throw new HttpError(404, 'Remboursement introuvable');
    res.json({ ok: true });
  });

  /* ── Commission de l'école, mois par mois ── */
  router.get('/commission', (_req, res) => res.json(commissionByMonth(db)));

  /* Fil d'activité : qui a fait quoi, pour le tableau de bord. */
  router.get('/activity', (_req, res) => {
    const items = [
      ...db.prepare(`SELECT 'remplissage' AS kind, r.id, r.date, r.created_at, r.done_by, m.name AS label,
          (SELECT COALESCE(SUM(sold), 0) FROM refill_lines l WHERE l.refill_id = r.id) AS qty
        FROM refills r JOIN machines m ON m.id = r.machine_id ORDER BY r.created_at DESC LIMIT 15`).all(),
      ...db.prepare(`SELECT 'achat' AS kind, pu.id, pu.date, pu.created_at, pu.done_by, COALESCE(pu.supplier, 'Achat') AS label,
          (SELECT COALESCE(SUM(units * unit_cost_cents), 0) FROM purchase_lines l WHERE l.purchase_id = pu.id) AS qty
        FROM purchases pu ORDER BY pu.created_at DESC LIMIT 15`).all(),
      ...db.prepare(`SELECT 'machine_' || e.type AS kind, e.id, e.date, e.created_at, e.done_by, m.name || ' : ' || e.title AS label, e.status AS qty
        FROM machine_events e JOIN machines m ON m.id = e.machine_id ORDER BY e.created_at DESC LIMIT 15`).all(),
    ].map(withPeople).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 15);
    res.json(items);
  });

  return router;
}
