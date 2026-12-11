import { HttpError } from './errors.js';
import { getSettings } from '../services/settings.js';

/** Garde seulement des prénoms connus (Réglages → associés), sans doublon. */
export function checkDoneBy(db, list = []) {
  const members = getSettings(db).members;
  const unknown = list.filter((n) => !members.includes(n));
  if (unknown.length) throw new HttpError(400, `Personne inconnue : ${unknown.join(', ')} (voir Réglages)`);
  return JSON.stringify([...new Set(list)]);
}

/** « Payé par » : un associé, ou null pour l'argent commun. */
export function checkPayer(db, name) {
  if (!name) return null;
  if (!getSettings(db).members.includes(name)) throw new HttpError(400, `Personne inconnue : ${name} (voir Réglages)`);
  return name;
}

export const parseDoneBy = (v) => {
  try { const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
};

/** Remplace la colonne JSON done_by par un tableau dans une ligne renvoyée au front. */
export const withPeople = (row) => (row ? { ...row, done_by: parseDoneBy(row.done_by) } : row);
