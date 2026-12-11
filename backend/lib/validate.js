import { z } from 'zod';

export const id = z.coerce.number().int().positive();
export const cents = z.coerce.number().int().min(0).max(100_000_000);
export const qty = z.coerce.number().int().min(0).max(100_000);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date au format AAAA-MM-JJ');
export const text = (max = 200) => z.string().trim().max(max);
export const optText = (max = 200) => z.string().trim().max(max).nullish().transform((v) => v || null);

/** Photo d'un produit : un fichier de public/produits (jamais un chemin ni une adresse). */
export const imageName = z.string().regex(/^[a-z0-9-]{1,60}\.(webp|png|jpg)$/, 'nom de photo invalide').nullish().transform((v) => v || null);

/** Qui a fait l'action : des prénoms de la liste des associés (Réglages). */
export const doneBy = z.array(z.string().trim().min(1).max(40)).max(10).default([]);

export const parseId = (v) => id.parse(v);
export const today = () => new Date().toISOString().slice(0, 10);
export const now = () => new Date().toISOString();
