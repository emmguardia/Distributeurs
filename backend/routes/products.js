import { Router } from 'express';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { cents, imageName, now, optText, parseId, qty, text } from '../lib/validate.js';
import { stockLevels } from '../services/stock.js';

const body = z.object({
  name: text(120).min(1),
  category: z.enum(['snack', 'boisson', 'cafe', 'autre']),
  sale_price_cents: cents,
  pack_price_cents: cents,
  units_per_pack: z.coerce.number().int().min(1).max(10_000),
  min_stock: qty,
  supplier: optText(120),
  active: z.boolean(),
  image: imageName,
});

export function productsRouter(db) {
  const router = Router();

  router.get('/', (_req, res) => res.json(stockLevels(db)));

  router.post('/', (req, res) => {
    const p = body.parse(req.body);
    const { lastInsertRowid } = db.prepare(`INSERT INTO products
      (name, category, sale_price_cents, pack_price_cents, units_per_pack, min_stock, supplier, active, image, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(p.name, p.category, p.sale_price_cents, p.pack_price_cents, p.units_per_pack, p.min_stock, p.supplier, p.active ? 1 : 0, p.image, now());
    res.status(201).json({ id: Number(lastInsertRowid) });
  });

  router.put('/:id', (req, res) => {
    const pid = parseId(req.params.id);
    const p = body.parse(req.body);
    const r = db.prepare(`UPDATE products SET name = ?, category = ?, sale_price_cents = ?, pack_price_cents = ?,
      units_per_pack = ?, min_stock = ?, supplier = ?, active = ?, image = ? WHERE id = ?`)
      .run(p.name, p.category, p.sale_price_cents, p.pack_price_cents, p.units_per_pack, p.min_stock, p.supplier, p.active ? 1 : 0, p.image, pid);
    if (!r.changes) throw new HttpError(404, 'Produit introuvable');
    res.json({ ok: true });
  });

  router.put('/:id/price', (req, res) => {
    const pid = parseId(req.params.id);
    const { sale_price_cents } = z.object({ sale_price_cents: cents.max(10_000) }).parse(req.body);
    const r = db.prepare('UPDATE products SET sale_price_cents = ? WHERE id = ?').run(sale_price_cents, pid);
    if (!r.changes) throw new HttpError(404, 'Produit introuvable');
    res.json({ ok: true });
  });

  /* Suppression seulement si le produit n'a aucun historique ; sinon, le désactiver. */
  router.delete('/:id', (req, res) => {
    const pid = parseId(req.params.id);
    const used = db.prepare(`SELECT
      (SELECT COUNT(*) FROM stock_moves WHERE product_id = ?) + (SELECT COUNT(*) FROM refill_lines WHERE product_id = ?)
      + (SELECT COUNT(*) FROM purchase_lines WHERE product_id = ?) AS n`).get(pid, pid, pid).n;
    if (used) throw new HttpError(409, 'Ce produit a un historique : désactive-le plutôt que de le supprimer');
    db.prepare('UPDATE slots SET product_id = NULL WHERE product_id = ?').run(pid);
    db.prepare('DELETE FROM products WHERE id = ?').run(pid);
    res.json({ ok: true });
  });

  return router;
}
