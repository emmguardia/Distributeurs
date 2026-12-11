import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const ERRORS = {
  refuse: 'Ton compte Authentik n\'a pas accès à cette application. Demande à être ajouté au bon groupe.',
  expiree: 'La connexion a pris trop de temps. Réessaie.',
  echec: 'La connexion avec Authentik a échoué. Réessaie.',
};

export default function Login() {
  const [mode, setMode] = useState(null);
  const error = ERRORS[new URLSearchParams(window.location.search).get('erreur')];
  useEffect(() => { api.get('/auth/mode').then((r) => setMode(r.mode)).catch(() => setMode('oidc')); }, []);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="h-10 w-10" />
          <div>
            <div className="text-lg font-semibold tracking-tight">Distributeurs</div>
            <div className="text-sm text-ink-3">Simulation, machines, stock et commandes</div>
          </div>
        </div>
        <div className="panel panel-pad space-y-4">
          {error && <div className="rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700">{error}</div>}
          <a href="/api/auth/login" className="btn-primary w-full py-2.5">
            {mode === 'local' ? 'Entrer (mode local)' : 'Se connecter avec Authentik'}
          </a>
          <p className="text-xs leading-relaxed text-ink-3">
            {mode === 'local'
              ? 'Authentik n\'est pas encore configuré : l\'app n\'est accessible que depuis cet ordinateur.'
              : 'Connexion par le compte Zenix (access.zenixweb.fr). Aucun mot de passe n\'est stocké ici.'}
          </p>
        </div>
      </div>
    </div>
  );
}
