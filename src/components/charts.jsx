import { ResponsiveContainer } from 'recharts';

/** Couleurs des graphiques : cohérentes d'une page à l'autre. */
export const C = {
  revenue: '#1f7a66',
  margin: '#6fb3a1',
  net: '#17191c',
  cost: '#c9c6b8',
  commission: '#b7791f',
  cotisations: '#8a6fb3',
  fees: '#5b8fc7',
  losses: '#c0392b',
  fixed: '#9ca1a8',
  loan: '#d68a5c',
  location: '#b7791f',
  grid: '#ecebe4',
  axis: '#6b7078',
};

export const PALETTE = ['#1f7a66', '#5b8fc7', '#b7791f', '#8a6fb3', '#c0392b', '#6fb3a1', '#d68a5c', '#6b7078'];

export const axisProps = {
  tick: { fill: C.axis, fontSize: 12 },
  tickLine: false,
  axisLine: { stroke: C.grid },
};

export const tooltipProps = {
  contentStyle: { borderRadius: 10, border: '1px solid #dedcd2', fontSize: 13, boxShadow: '0 4px 16px rgba(0,0,0,.06)' },
  labelStyle: { fontWeight: 600, color: '#17191c', marginBottom: 4 },
  cursor: { fill: 'rgba(23,25,28,0.04)' },
};

/* Légende lisible : le texte reste foncé, seule la pastille porte la couleur de la série. */
export const legendProps = {
  iconSize: 10,
  wrapperStyle: { fontSize: 13, paddingTop: 6 },
  formatter: (value) => <span style={{ color: '#3a3e44' }}>{value}</span>,
};

/** Étiquette d'axe sur une ligne, raccourcie avec « … » si trop longue (nom complet au survol). */
export function shortTick(maxChars) {
  return function Tick({ x, y, payload, textAnchor = 'end' }) {
    const full = String(payload?.value ?? '');
    const text = full.length > maxChars ? `${full.slice(0, maxChars - 1).trimEnd()}…` : full;
    return (
      <text x={x} y={y} dy={4} textAnchor={textAnchor} fill={C.axis} fontSize={12}>
        <title>{full}</title>
        {text}
      </text>
    );
  };
}

export function ChartBox({ height = 260, children }) {
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
    </div>
  );
}

export const kEuro = (v) => {
  const a = Math.abs(v);
  if (a >= 1000) return `${(v / 1000).toFixed(a >= 10000 ? 0 : 1).replace('.', ',')} k€`;
  return `${Math.round(v)} €`;
};
