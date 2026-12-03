import { useEffect, useState } from 'react';

/* ------------------------------------------------------------------ */
/* Storage, client id, headers (shared by every page)                  */
/* ------------------------------------------------------------------ */
export const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const makeClientId = () => {
  let id = store.get('bokhub_client_id');
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
    store.set('bokhub_client_id', id);
  }
  return id;
};
export const CLIENT_ID = makeClientId();
export const apiHeaders = { 'Content-Type': 'application/json', 'x-client-id': CLIENT_ID };

export const formatDate = (iso, withYear = false) => {
  if (!iso) return '';
  const opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
  if (withYear) opts.year = 'numeric';
  return new Date(iso).toLocaleString('en-US', opts);
};

/* ------------------------------------------------------------------ */
/* Theme (same palettes as HomePage + Navbar)                          */
/* ------------------------------------------------------------------ */
export const THEMES = {
  emerald: { bg: '#050806', card: '#0d1a13', border: '#1e3a2b', accent: '#8bff5e', accent2: '#4ade80', muted: '#9ca3af' },
  violet: { bg: '#090713', card: '#151022', border: '#33245c', accent: '#a78bfa', accent2: '#ec4899', muted: '#aaa0bd' },
  ocean: { bg: '#041014', card: '#08202a', border: '#164e63', accent: '#22d3ee', accent2: '#60a5fa', muted: '#94a3b8' },
  sunset: { bg: '#120806', card: '#21100a', border: '#7c2d12', accent: '#fb923c', accent2: '#facc15', muted: '#c4a48f' },
};

export function useTheme() {
  const [name, setName] = useState(() => store.get('bokhubTheme') || 'emerald');
  useEffect(() => {
    const sync = () => setName(store.get('bokhubTheme') || 'emerald');
    window.addEventListener('storage', sync);
    const timer = setInterval(sync, 1500);
    return () => { window.removeEventListener('storage', sync); clearInterval(timer); };
  }, []);
  return THEMES[name] || THEMES.emerald;
}

export const cardStyle = (t) => ({ background: t.card, border: `1px solid ${t.border}` });
export const gradient = (t) => `linear-gradient(135deg, ${t.accent}, ${t.accent2})`;

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */
export const Svg = ({ className = 'w-4 h-4', children, sw = 2 }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const CheckIcon = ({ className }) => <Svg className={className} sw={3}><path d="M5 13l4 4L19 7" /></Svg>;
export const CloseIcon = ({ className }) => <Svg className={className} sw={2.5}><path d="M18 6L6 18M6 6l12 12" /></Svg>;
export const TrashIcon = ({ className }) => (
  <Svg className={className}>
    <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
  </Svg>
);
export const KeyIcon = ({ className }) => (
  <Svg className={className}><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3m-3 3l3 3m-5-1l2 2" /></Svg>
);
export const LayersIcon = ({ className }) => (
  <Svg className={className}><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></Svg>
);
export const CodeIcon = ({ className }) => <Svg className={className}><path d="M8 8l-5 4 5 4M16 8l5 4-5 4M14 5l-4 14" /></Svg>;
export const ShieldIcon = ({ className }) => (
  <Svg className={className}><path d="M12 3l8 3v6c0 4.5-3.2 8.2-8 9-4.8-.8-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></Svg>
);
export const LockIcon = ({ className }) => (
  <Svg className={className}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></Svg>
);
export const UnlockIcon = ({ className }) => (
  <Svg className={className}><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 017.5-1.9" /></Svg>
);
export const BoltIcon = ({ className }) => <Svg className={className}><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" /></Svg>;
export const GemIcon = ({ className }) => (
  <Svg className={className}>
    <path d="M6 3h12l4 6-10 12L2 9l4-6z" /><path d="M2 9h20M9 3l3 6 3-6M12 21L9 9m3 12l3-12" />
  </Svg>
);
export const RefreshIcon = ({ className }) => (
  <Svg className={className}><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" /></Svg>
);
export const DiscordIcon = ({ className = 'w-4 h-4' }) => (
  <svg className={`${className} text-indigo-400`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M19.3 5.4A16.4 16.4 0 0015.2 4l-.2.4a15 15 0 013.7 1.8 14.6 14.6 0 00-13.4 0A15 15 0 019 4.4L8.8 4a16.4 16.4 0 00-4.1 1.4C2.1 9.3 1.4 13.1 1.7 16.9a16.5 16.5 0 005 2.5l1.1-1.7a10.6 10.6 0 01-1.7-.8l.4-.3a11.7 11.7 0 0010.1 0l.4.3c-.5.3-1.1.6-1.7.8l1.1 1.7a16.4 16.4 0 005-2.5c.4-4.4-.7-8.2-3.1-11.5zM8.7 14.6c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2zm6.6 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2z" />
  </svg>
);
export const ProviderIcon = ({ type, className = 'w-4 h-4' }) =>
  type === 'LootLabs' ? (
    <svg className={`${className} text-purple-400`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
    </svg>
  ) : (
    <svg className={`${className} text-sky-400`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.9 12a5 5 0 015-5h3v2.2h-3a2.8 2.8 0 000 5.6h3V17h-3a5 5 0 01-5-5zm16.2 0a5 5 0 01-5 5h-3v-2.2h3a2.8 2.8 0 000-5.6h-3V7h3a5 5 0 015 5zM8 11h8v2H8z" />
    </svg>
  );

/* ------------------------------------------------------------------ */
/* Layout & primitives                                                 */
/* ------------------------------------------------------------------ */
export function PageShell({ t, children, width = 'max-w-xl' }) {
  return (
    <div
      className="min-h-screen text-white"
      style={{
        background: `radial-gradient(circle at top left, ${t.accent}22, transparent 35%), radial-gradient(circle at bottom right, ${t.accent2}14, transparent 40%), ${t.bg}`,
      }}
    >
      <style>{`
        .bh-lift{transition:transform .2s ease,border-color .2s ease,background .2s ease}
        .bh-lift:hover{transform:translateY(-2px)}
        @keyframes bhIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        .bh-in{animation:bhIn .35s ease both}
        @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
      `}</style>
      <div className={`${width} mx-auto px-4 py-10 md:py-14`}>{children}</div>
    </div>
  );
}

export function PageHeader({ t, eyebrow, title, subtitle, center = false, accent }) {
  const c = accent || t.accent;
  return (
    <header className={`mb-8 ${center ? 'text-center' : ''}`}>
      {eyebrow && (
        <p className="text-xs font-black uppercase tracking-widest mb-2" style={{ color: c }}>{eyebrow}</p>
      )}
      <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-2">{title}</h1>
      {subtitle && <p className="text-sm leading-relaxed" style={{ color: t.muted }}>{subtitle}</p>}
    </header>
  );
}

export function PrimaryBtn({ t, color, children, className = '', ...props }) {
  const bg = color || gradient(t);
  return (
    <button
      {...props}
      className={`w-full font-black py-3 rounded-xl text-sm text-black transition-all hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 ${className}`}
      style={{ background: bg, boxShadow: `0 14px 40px ${t.accent}26` }}
    >
      {children}
    </button>
  );
}

export function GhostBtn({ t, children, className = '', danger = false, ...props }) {
  return (
    <button
      {...props}
      className={`font-bold py-2.5 px-4 rounded-xl text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed hover:bg-white/5 ${className}`}
      style={{
        border: `1px solid ${danger ? '#ef444455' : t.border}`,
        color: danger ? '#f87171' : '#e5e7eb',
        background: danger ? '#ef444418' : '#00000033',
      }}
    >
      {children}
    </button>
  );
}

export function Toast({ t, color, children }) {
  const c = color || t.accent;
  return (
    <div
      role="status"
      className="fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 text-xs font-bold px-4 py-2.5 rounded-xl shadow-lg bh-in"
      style={{ background: t.card, border: `1px solid ${c}66`, color: c, boxShadow: `0 12px 40px #000a` }}
    >
      <CheckIcon className="w-4 h-4" />
      {children}
    </div>
  );
}

export function ErrorBox({ children, onClose }) {
  return (
    <div role="alert" className="mb-5 flex items-start gap-3 text-red-300 text-xs bg-red-500/10 p-3 rounded-xl border border-red-500/25">
      <span className="flex-1 leading-relaxed">{children}</span>
      {onClose && (
        <button onClick={onClose} aria-label="Dismiss" className="text-red-300/70 hover:text-red-200"><CloseIcon className="w-3.5 h-3.5" /></button>
      )}
    </div>
  );
}

export function Modal({ t, title, children, footer, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4" onClick={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm rounded-2xl p-5 bh-in"
        style={cardStyle(t)}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-black mb-2">{title}</h3>
        <div className="text-xs leading-relaxed mb-5" style={{ color: t.muted }}>{children}</div>
        <div className="flex gap-2 justify-end">{footer}</div>
      </div>
    </div>
  );
}

/* circular progress used on key cards */
export function ProgressRing({ done, total, t, size = 46, ready = false }) {
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const pct = total ? Math.min(1, done / total) : 0;
  return (
    <span className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.border} strokeWidth="4" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={t.accent} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} style={{ transition: 'stroke-dashoffset .6s ease' }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-black">
        {ready ? <CheckIcon className="w-4 h-4" /> : `${done}/${total}`}
      </span>
    </span>
  );
}