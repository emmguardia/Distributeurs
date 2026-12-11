const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const eur2 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const n0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const n1 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

/** Euros arrondis à l'euro (montants en euros). */
export const euros = (v) => eur.format(Number(v) || 0);
/** Euros au centime (montants en euros). */
export const euros2 = (v) => eur2.format(Number(v) || 0);
/** Montants en centimes. */
export const cents = (c) => eur2.format((Number(c) || 0) / 100);
export const centsRound = (c) => eur.format((Number(c) || 0) / 100);
export const int = (v) => n0.format(Number(v) || 0);
export const dec = (v) => n1.format(Number(v) || 0);
export const percent = (v) => pct.format(Number(v) || 0);

export const toCents = (euroString) => {
  const v = Number(String(euroString).replace(',', '.').replace(/\s/g, ''));
  return Number.isFinite(v) ? Math.round(v * 100) : 0;
};
export const fromCents = (c) => ((Number(c) || 0) / 100).toFixed(2);

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const monthLabel = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${String(y).slice(2)}`;
};
export const dateFr = (iso) => {
  if (!iso) return '';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
};
export const todayIso = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
export const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000) : null);
