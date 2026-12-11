import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

/** Données partagées par toutes les pages : utilisateur connecté et réglages (dont les associés). */
const AppContext = createContext({ user: null, settings: null, reloadSettings: () => {} });

export function AppProvider({ user, children }) {
  const [settings, setSettings] = useState(null);
  const reloadSettings = useCallback(() => api.get('/settings').then(setSettings).catch(() => {}), []);
  useEffect(() => { reloadSettings(); }, [reloadSettings]);
  return <AppContext.Provider value={{ user, settings, reloadSettings }}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);

/** Prénom de l'utilisateur connecté s'il fait partie des associés (pour pré-cocher « qui »). */
export function useMe() {
  const { user, settings } = useApp();
  const members = settings?.members || [];
  const accounts = settings?.memberAccounts || {};
  const ids = [user?.username, user?.email].filter(Boolean).map((x) => x.toLowerCase());
  const declared = members.find((m) => (accounts[m] || []).some((a) => ids.includes(String(a).toLowerCase())));
  if (declared) return declared;
  const first = (user?.name || '').trim().split(/\s+/)[0]?.toLowerCase();
  return members.find((m) => m.toLowerCase() === first) || null;
}
