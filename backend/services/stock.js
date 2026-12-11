import { getSettings } from './settings.js';

const DAY = 86_400_000;

/** Stock par produit : réserve (somme des mouvements) + quantité dans les machines. */
export function stockLevels(db) {
  return db.prepare(`
    SELECT p.*,
      COALESCE((SELECT SUM(qty) FROM stock_moves m WHERE m.product_id = p.id), 0) AS reserve,
      COALESCE((SELECT SUM(quantity) FROM slots s WHERE s.product_id = p.id), 0)  AS in_machines,
      (SELECT COUNT(*) FROM slots s WHERE s.product_id = p.id)                    AS slot_count
    FROM products p
    ORDER BY p.active DESC, p.category, p.name
  `).all().map((p) => ({
    ...p,
    unit_cost_cents: Math.round(p.pack_price_cents / p.units_per_pack),
    total: p.reserve + p.in_machines,
  }));
}

/**
 * Rythme de ventes par produit (unités par jour calendaire) sur la période observée.
 * Les ventes sont celles comptées aux visites de remplissage.
 */
export function salesRates(db, windowDays) {
  const last = db.prepare('SELECT MAX(date) AS d FROM refills').get()?.d;
  if (!last) return new Map();
  // Période qui se termine au dernier comptage (les ventes ne sont connues qu'aux visites)…
  const end = new Date(last).getTime();
  const windowStart = end - windowDays * DAY;
  const out = new Map();
  // …et qui commence, pour chaque produit, à sa première mise en machine : un produit ajouté
  // récemment n'est pas pénalisé par les semaines où il n'était pas encore vendu.
  const products = db.prepare(`
    SELECT l.product_id, MIN(r.date) AS first_seen
    FROM refill_lines l JOIN refills r ON r.id = l.refill_id
    WHERE l.product_id IS NOT NULL AND l.added > 0
    GROUP BY l.product_id`).all();
  const soldSince = db.prepare(`
    SELECT COALESCE(SUM(l.sold), 0) AS sold
    FROM refill_lines l JOIN refills r ON r.id = l.refill_id
    WHERE l.product_id = ? AND r.date > ?`);
  for (const p of products) {
    const start = Math.max(windowStart, new Date(p.first_seen).getTime());
    const days = (end - start) / DAY;
    if (days < 1) continue; // pas encore assez de recul pour ce produit
    const { sold } = soldSince.get(p.product_id, new Date(start).toISOString().slice(0, 10));
    out.set(p.product_id, { sold, perDay: sold / days, days });
  }
  return out;
}

/** Prévision de commande : ce qu'il faut acheter pour couvrir délai + horizon, arrondi au lot. */
export function forecast(db, overrides = {}) {
  const settings = { ...getSettings(db), ...overrides };
  const rates = salesRates(db, settings.windowDays);
  const coverDays = settings.leadDays + settings.horizonDays;
  return stockLevels(db).filter((p) => p.active).map((p) => {
    const rate = rates.get(p.id)?.perDay ?? 0;
    const need = rate * coverDays + p.min_stock;
    const missing = p.slot_count > 0 || rate > 0 || p.min_stock > 0 ? Math.max(0, Math.ceil(need - p.total)) : 0;
    const packs = missing > 0 ? Math.ceil(missing / p.units_per_pack) : 0;
    const daysLeft = rate > 0 ? p.total / rate : null;
    // Un produit qui n'est dans aucune machine et dont on n'a pas de stock n'est pas « en rupture » : il n'est pas utilisé.
    const used = p.slot_count > 0 || p.total !== 0 || rate > 0;
    let status = 'ok';
    if (!used) status = 'inutilise';
    else if (p.total <= 0) status = 'rupture';
    else if (daysLeft !== null && daysLeft < settings.leadDays) status = 'urgent';
    else if (packs > 0) status = 'a_commander';
    return {
      product_id: p.id,
      name: p.name,
      image: p.image,
      category: p.category,
      supplier: p.supplier,
      reserve: p.reserve,
      in_machines: p.in_machines,
      total: p.total,
      min_stock: p.min_stock,
      per_day: Math.round(rate * 100) / 100,
      days_left: daysLeft === null ? null : Math.round(daysLeft * 10) / 10,
      units_per_pack: p.units_per_pack,
      packs,
      units: packs * p.units_per_pack,
      cost_cents: packs * p.pack_price_cents,
      status,
    };
  });
}
