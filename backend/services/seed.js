import { now } from '../lib/validate.js';
import { defaultScenario } from '../../shared/defaultScenario.js';

const CATEGORY = { snack: 'snack', boissons: 'boisson', cafe: 'cafe' };

/**
 * Premier démarrage : crée le scénario de référence et le catalogue de produits
 * à partir du tableau. Ne fait rien si la base contient déjà des données.
 */
export function seed(db) {
  const t = now();
  if (!db.prepare('SELECT COUNT(*) AS n FROM scenarios').get().n) {
    db.prepare('INSERT INTO scenarios (name, data, is_reference, created_at, updated_at) VALUES (?, ?, 1, ?, ?)')
      .run('Tableau de départ (frais complétés)', JSON.stringify(defaultScenario()), t, t);
  }
  if (!db.prepare('SELECT COUNT(*) AS n FROM products').get().n) {
    const insert = db.prepare(`INSERT INTO products (name, category, sale_price_cents, pack_price_cents, units_per_pack, min_stock, supplier, active, image, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'Promocash', ?, ?, ?)`);
    for (const p of defaultScenario().products) {
      if (p.name.startsWith('À préciser')) continue;
      insert.run(p.name, CATEGORY[p.machineId] || 'autre', Math.round(p.prixVente * 100), Math.round(p.prixLot * 100),
        Math.max(1, Math.round(p.unitesLot)), 0, p.actif ? 1 : 0, p.image, t);
    }
  }
}
