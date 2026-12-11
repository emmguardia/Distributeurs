import { useEffect, useState } from 'react';

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, actions, children, className = '', pad = true }) {
  return (
    <section className={`panel ${className}`}>
      {(title || actions) && (
        <div className="flex items-center justify-between gap-3 border-b border-paper-2 px-4 py-3 md:px-5">
          {title && <h2>{title}</h2>}
          {actions}
        </div>
      )}
      <div className={pad ? 'panel-pad' : ''}>{children}</div>
    </section>
  );
}

export function Stat({ label, value, hint, tone }) {
  const color = tone === 'bad' ? 'text-bad-700' : tone === 'good' ? 'text-brand-700' : tone === 'warn' ? 'text-warn-700' : 'text-ink';
  return (
    <div className="panel px-4 py-3">
      <div className="text-xs font-medium text-ink-3">{label}</div>
      <div className={`mt-1 text-xl font-semibold tabular md:text-2xl ${color}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-ink-3">{hint}</div>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-4 flex flex-wrap gap-1 rounded-lg bg-paper-2 p-1" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium transition ${
            value === t.id ? 'bg-white text-ink shadow-sm' : 'text-ink-3 hover:text-ink'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-4">{hint}</span>}
    </label>
  );
}

/**
 * Champ numérique qui accepte la virgule et ne pousse la valeur qu'une fois valide.
 * scale : 100 pour saisir un pourcentage stocké en fraction (10 → 0,10).
 */
export function NumberInput({ value, onChange, step = 'any', min, max, scale = 1, suffix, className = '', small, ...rest }) {
  const shown = value === null || value === undefined || Number.isNaN(value) ? '' : String(+(value * scale).toFixed(6)).replace('.', ',');
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(shown); }, [shown, focused]);
  return (
    <div className={`relative ${className}`}>
      <input
        inputMode="decimal"
        className={`field ${small ? 'field-sm' : ''} tabular ${suffix ? 'pr-9' : ''}`}
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setText(shown); }}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value.replace(',', '.').replace(/\s/g, ''));
          if (e.target.value.trim() !== '' && Number.isFinite(v)) {
            let out = v / scale;
            if (min !== undefined) out = Math.max(min, out);
            if (max !== undefined) out = Math.min(max, out);
            onChange(out);
          }
        }}
        step={step}
        {...rest}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-ink-4">{suffix}</span>}
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max = 9999 }) {
  const set = (v) => onChange(Math.min(max, Math.max(min, v)));
  return (
    <div className="flex items-center gap-1">
      <button type="button" className="btn-icon h-10 w-10 text-lg" onClick={() => set(value - 1)} aria-label="Moins">−</button>
      <input
        inputMode="numeric"
        className="field w-14 px-1 text-center tabular"
        value={value}
        onChange={(e) => {
          const v = parseInt(e.target.value, 10);
          set(Number.isFinite(v) ? v : 0);
        }}
        onFocus={(e) => e.target.select()}
      />
      <button type="button" className="btn-icon h-10 w-10 text-lg" onClick={() => set(value + 1)} aria-label="Plus">+</button>
    </div>
  );
}

export function Toggle({ checked, onChange, label }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <span
        role="switch"
        aria-checked={checked}
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!checked); } }}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 rounded-full transition ${checked ? 'bg-brand-500' : 'bg-paper-3'}`}
      >
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
      {label && <span>{label}</span>}
    </label>
  );
}

/** « Qui a fait ? » : un bouton par associé (Réglages), plusieurs possibles. */
export function PeoplePicker({ members = [], value = [], onChange, label = 'Qui ?' }) {
  const toggle = (m) => onChange(value.includes(m) ? value.filter((x) => x !== m) : [...value, m]);
  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex flex-wrap gap-2">
        {members.map((m) => {
          const on = value.includes(m);
          return (
            <button key={m} type="button" onClick={() => toggle(m)} aria-pressed={on}
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-medium transition ${on ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-paper-3 bg-white text-ink-3 hover:text-ink'}`}>
              <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${on ? 'bg-brand-500 text-white' : 'bg-paper-2 text-ink-3'}`}>{m.charAt(0)}</span>
              {m}
            </button>
          );
        })}
        {members.length > 1 && (
          <button type="button" onClick={() => onChange(value.length === members.length ? [] : [...members])}
            className="rounded-full px-2 py-1.5 text-xs text-ink-3 underline-offset-2 hover:underline">
            {value.length === members.length ? 'Personne' : 'Tous'}
          </button>
        )}
      </div>
    </div>
  );
}

/** Petites pastilles avec les initiales de qui a fait l'action. */
export function People({ list = [] }) {
  if (!list.length) return <span className="text-ink-4">—</span>;
  return (
    <span className="inline-flex items-center gap-1" title={list.join(' et ')}>
      {list.map((n) => (
        <span key={n} className="flex h-6 items-center rounded-full bg-paper-2 px-2 text-xs font-medium text-ink-2">{n}</span>
      ))}
    </span>
  );
}

/** Photo d'un produit (fichier de public/produits), ou un carré neutre s'il n'y en a pas. */
export function ProductThumb({ image, name = '', size = 36 }) {
  const style = { width: size, height: size };
  if (!image) {
    return (
      <span style={style} className="inline-flex shrink-0 items-center justify-center rounded-md bg-paper-2 text-xs font-semibold text-ink-4" aria-hidden="true">
        {name.trim().charAt(0).toUpperCase()}
      </span>
    );
  }
  return <img src={`/produits/${image}`} alt="" loading="lazy" style={style} className="shrink-0 rounded-md bg-white object-contain ring-1 ring-paper-2" />;
}

export function Empty({ title, children }) {
  return (
    <div className="rounded-xl border border-dashed border-paper-3 px-5 py-10 text-center">
      <div className="font-medium">{title}</div>
      {children && <div className="mt-1 text-sm text-ink-3">{children}</div>}
    </div>
  );
}

export function ErrorNote({ children }) {
  if (!children) return null;
  return <div className="rounded-lg border border-bad-50 bg-bad-50 px-3 py-2 text-sm text-bad-700">{children}</div>;
}

export function Loading() {
  return <div className="py-16 text-center text-sm text-ink-3">Chargement…</div>;
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 md:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title}
        className={`flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white md:rounded-2xl ${wide ? 'md:max-w-3xl' : 'md:max-w-lg'}`}>
        <div className="flex items-center justify-between border-b border-paper-2 px-5 py-3">
          <h2>{title}</h2>
          <button className="btn-icon h-8 w-8" onClick={onClose} aria-label="Fermer">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M2 2l10 10M12 2L2 12" /></svg>
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-paper-2 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Message temporaire en bas de l'écran. */
let pushToast = () => {};
export const toast = (msg, tone = 'ok') => pushToast({ msg, tone, id: Math.random() });
export function Toasts() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    pushToast = (t) => {
      setItems((l) => [...l, t]);
      setTimeout(() => setItems((l) => l.filter((x) => x.id !== t.id)), 3500);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 md:bottom-6">
      {items.map((t) => (
        <div key={t.id} className={`pointer-events-auto rounded-lg px-4 py-2 text-sm text-white shadow-lg ${t.tone === 'bad' ? 'bg-bad-700' : 'bg-ink'}`}>
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export function ConfirmButton({ onConfirm, children, className = 'btn-danger', question = 'Confirmer ?' }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={className} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>
      {armed ? question : children}
    </button>
  );
}
