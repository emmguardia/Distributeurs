import { useEffect, useState } from 'react';
import { api } from './lib/api.js';
import { AppProvider } from './lib/app.jsx';
import { Link, match, navigate, useLocation } from './lib/router.jsx';
import { Loading, Toasts } from './components/ui.jsx';
import {
  IconDashboard, IconFile, IconGear, IconLedger, IconLogout, IconMachine, IconMore, IconRefill, IconSimulation, IconStock, IconTag,
} from './components/icons.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Simulation from './pages/Simulation.jsx';
import Machines from './pages/Machines.jsx';
import MachineDetail from './pages/MachineDetail.jsx';
import Refill from './pages/Refill.jsx';
import Stock from './pages/Stock.jsx';
import Tarifs from './pages/Tarifs.jsx';
import Compta from './pages/Compta.jsx';
import Documents from './pages/Documents.jsx';
import Reglages from './pages/Reglages.jsx';

const starts = (prefix) => (p) => p === prefix || p.startsWith(`${prefix}/`);

/* Les salons de l'outil du quotidien ; la simulation est à part, tout en bas. */
const MAIN = [
  { to: '/', label: 'Tableau de bord', short: 'Accueil', icon: IconDashboard, match: (p) => p === '/' },
  { to: '/remplir', label: 'Remplir une machine', short: 'Remplir', icon: IconRefill, match: starts('/remplir') },
];
const SALONS = [
  { to: '/stock', label: 'Stock et achats', short: 'Stock', icon: IconStock, match: starts('/stock') },
  { to: '/tarifs', label: 'Tarifs', short: 'Tarifs', icon: IconTag, match: starts('/tarifs') },
  { to: '/machines', label: 'Machines', short: 'Machines', icon: IconMachine, match: starts('/machines') },
  { to: '/compta', label: 'Comptabilité', short: 'Compta', icon: IconLedger, match: starts('/compta') },
  { to: '/documents', label: 'Documents', short: 'Documents', icon: IconFile, match: starts('/documents') },
];
const BOTTOM = [
  { to: '/reglages', label: 'Réglages', short: 'Réglages', icon: IconGear, match: starts('/reglages') },
];
const APART = { to: '/simulation', label: 'Simulation', short: 'Simulation', icon: IconSimulation, match: starts('/simulation') };

/* Téléphone : 4 raccourcis + « Plus » pour le reste */
const MOBILE = [MAIN[0], MAIN[1], SALONS[0], SALONS[2]];
const MOBILE_MORE = [SALONS[1], SALONS[3], SALONS[4], BOTTOM[0], APART];

function route(path) {
  let p;
  if (path === '/') return <Dashboard />;
  if (path === '/simulation') return <Simulation />;
  if (path === '/machines') return <Machines />;
  if ((p = match('/machines/:id', path))) return <MachineDetail id={p.id} />;
  if (path === '/remplir') return <Refill />;
  if ((p = match('/remplir/:id', path))) return <Refill machineId={p.id} />;
  if (path === '/stock') return <Stock />;
  if (path === '/tarifs') return <Tarifs />;
  if (path === '/compta') return <Compta />;
  if (path === '/documents') return <Documents />;
  if (path === '/reglages') return <Reglages />;
  return <div className="py-16 text-center text-ink-3">Page introuvable. <Link to="/" className="text-brand-600 underline">Retour à l'accueil</Link></div>;
}

function NavLink({ item, path }) {
  const active = item.match(path);
  return (
    <Link to={item.to}
      className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${active ? 'bg-white text-ink shadow-sm' : 'text-ink-3 hover:bg-paper-2 hover:text-ink'}`}>
      <item.icon className={active ? 'text-brand-500' : ''} />
      {item.label}
    </Link>
  );
}

export default function App() {
  const { path } = useLocation();
  const [session, setSession] = useState(undefined);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    api.get('/auth/me').then(setSession).catch(() => setSession(null));
    const expired = () => setSession(null);
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, []);
  useEffect(() => { setMoreOpen(false); }, [path]);

  if (session === undefined) return <Loading />;
  if (!session || path === '/connexion') {
    if (session && path === '/connexion') navigate('/', { replace: true });
    return <Login />;
  }

  const logout = async () => {
    await api.post('/auth/logout').catch(() => {});
    setSession(null);
    navigate('/connexion', { replace: true });
  };

  return (
    <AppProvider user={session.user}>
      <div className="min-h-screen md:flex">
        {/* Barre latérale (ordinateur) */}
        <aside className="hidden w-64 shrink-0 flex-col border-r border-paper-3 bg-paper md:sticky md:top-0 md:flex md:h-screen">
          <div className="flex items-center gap-2.5 px-5 py-5">
            <img src="/favicon.svg" alt="" className="h-8 w-8" />
            <span className="text-[15px] font-semibold tracking-tight">Distributeurs</span>
          </div>
          <nav className="flex-1 space-y-0.5 overflow-y-auto px-3">
            {MAIN.map((n) => <NavLink key={n.to} item={n} path={path} />)}
            <div className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-ink-4">Salons</div>
            {SALONS.map((n) => <NavLink key={n.to} item={n} path={path} />)}
            <div className="pt-4" />
            {BOTTOM.map((n) => <NavLink key={n.to} item={n} path={path} />)}
            <div className="mx-3 my-4 border-t border-paper-3" />
            <div className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-4">Avant d'investir</div>
            <NavLink item={APART} path={path} />
          </nav>
          <div className="border-t border-paper-3 px-5 py-4 text-sm">
            <div className="truncate font-medium">{session.user.name || 'Utilisateur'}</div>
            <div className="truncate text-xs text-ink-3">{session.mode === 'oidc' ? session.user.email : 'Mode local'}</div>
            <button onClick={logout} className="mt-3 inline-flex items-center gap-2 text-ink-3 hover:text-ink">
              <IconLogout width={16} height={16} /> Se déconnecter
            </button>
          </div>
        </aside>

        {/* En-tête (téléphone) */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-paper-3 bg-paper/95 px-4 py-3 backdrop-blur md:hidden">
          <div className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-6 w-6" />
            <span className="font-semibold">Distributeurs</span>
          </div>
          <button onClick={logout} className="btn-icon h-8 w-8" aria-label="Se déconnecter"><IconLogout width={16} height={16} /></button>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-6xl flex-1 px-4 pb-28 pt-5 md:px-8 md:pb-12 md:pt-8">
          {route(path)}
        </main>

        {/* Menu « Plus » (téléphone) */}
        {moreOpen && (
          <div className="fixed inset-0 z-40 bg-ink/30 md:hidden" onClick={() => setMoreOpen(false)}>
            <div className="absolute inset-x-3 bottom-[76px] rounded-2xl bg-white p-2 shadow-xl" onClick={(e) => e.stopPropagation()}>
              {MOBILE_MORE.map((n) => (
                <Link key={n.to} to={n.to} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-[15px] font-medium ${n.match(path) ? 'bg-paper-2 text-ink' : 'text-ink-2'}`}>
                  <n.icon /> {n.label}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Barre de navigation (téléphone) */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-paper-3 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
          {MOBILE.map((n) => {
            const active = n.match(path);
            return (
              <Link key={n.to} to={n.to} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? 'text-brand-600' : 'text-ink-3'}`}>
                <n.icon width={22} height={22} />
                {n.short}
              </Link>
            );
          })}
          <button onClick={() => setMoreOpen((o) => !o)}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${moreOpen || MOBILE_MORE.some((n) => n.match(path)) ? 'text-brand-600' : 'text-ink-3'}`}>
            <IconMore width={22} height={22} /> Plus
          </button>
        </nav>
        <Toasts />
      </div>
    </AppProvider>
  );
}
