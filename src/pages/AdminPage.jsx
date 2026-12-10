import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getClientId } from '../utils/clientId';
import { API } from '../utils/api';

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */
const DAY = 24 * 60 * 60 * 1000;
const LIFETIME_HOURS = 9999999;
const LIFETIME_ISO = '2099-12-31T23:59:59.999Z';
const NAME_RE = /^[A-Za-z0-9_-]{4,64}$/;
const EMPTY_KEY = { keyString: '', durationHours: 24, type: 'premium', maxDevices: 1 };
const PAGE_SIZE = 10;
const FETCH_LIMIT = 100;

const C = { violet: '#6c4cf5', gold: '#e0a21b', ok: '#1f9d55', bad: '#d6454c', slate: '#a79fc2', track: '#ece7f6' };

const SORT_OPTIONS = [
  { value: 'createdAt:desc', label: 'Newest first' },
  { value: 'createdAt:asc', label: 'Oldest first' },
  { value: 'expiresAt:asc', label: 'Expiring soonest' },
  { value: 'expiresAt:desc', label: 'Expiring latest' },
  { value: 'key:asc', label: 'Name A–Z' },
  { value: 'key:desc', label: 'Name Z–A' },
  { value: 'deviceCount:desc', label: 'Most devices' },
  { value: 'type:desc', label: 'Type: Premium first' },
  { value: 'type:asc', label: 'Type: Free first' },
];

const FX_KEY = 'adminFx';
const FX_DEFAULT = {
  enabled: true, tilt: true, scene: true, charts: true, brand: true, intensity: 60, speed: 50,
  theme: 'dark', particles: true, density: 55, forceMotion: true,
};
const loadFx = () => {
  try { return { ...FX_DEFAULT, ...JSON.parse(localStorage.getItem(FX_KEY) || '{}') }; }
  catch { return { ...FX_DEFAULT }; }
};
const SCENE = [
  { l: '6%', t: '16%', s: 46, d: 1 }, { l: '90%', t: '10%', s: 34, d: 1.3 },
  { l: '78%', t: '62%', s: 60, d: 0.8 }, { l: '22%', t: '80%', s: 38, d: 1.1 },
  { l: '54%', t: '40%', s: 26, d: 1.6 },
];

const PROVIDERS = [
  { id: 'lootlabs', name: 'LootLabs' },
  { id: 'workink', name: 'Work.ink' },
];
const SUGGESTED_HOURS = [6, 12, 24, 48, 72, 96, 168, 336, 720];

const toForm = (s) => {
  const f = {
    providers: {},
    plans: {},
    checkpoint: {
      mode: (s && s.checkpoint && s.checkpoint.mode) || 'auto',
      kysUrl: (s && s.checkpoint && s.checkpoint.kysUrl) || '',
    },
  };
  PROVIDERS.forEach(({ id }) => {
    const p = (s && s.providers && s.providers[id]) || {};
    f.providers[id] = { enabled: p.enabled !== false, link: p.link || '', linkId: p.linkId || '' };
    f.plans[id] = Object.entries((s && s.plans && s.plans[id]) || {})
      .map(([h, v]) => ({
        hours: String(h),
        enabled: !v || v.enabled !== false,
        checkpoints: String((v && v.checkpoints) ?? 1),
        discord: !!(v && v.discord),
      }))
      .sort((a, b) => Number(a.hours) - Number(b.hours));
  });
  return f;
};

function normKys(v) {
  let u = String(v || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  let x;
  try { x = new URL(u); } catch (e) { throw new Error('KYS API URL is not valid.'); }
  if (x.protocol !== 'https:') throw new Error('KYS API URL must start with https://');
  if (x.pathname === '/' || x.pathname === '') x.pathname = '/api/v3/links';
  return x.toString();
}

function toPayload(form) {
  const out = { providers: {}, plans: {}, checkpoint: {} };
  PROVIDERS.forEach(({ id, name }) => {
    const p = form.providers[id];
    const link = p.link.trim();
    if (link && !/^https:\/\/\S{4,300}$/.test(link)) throw new Error(`${name} link must start with https://`);
    const linkId = p.linkId.trim();
    if (linkId && !/^[A-Za-z0-9_-]+$/.test(linkId)) throw new Error(`${name} link ID may only contain letters, numbers, - and _.`);
    out.providers[id] = { enabled: p.enabled, link, linkId };

    const rows = form.plans[id];
    if (!rows.length) throw new Error(`${name}: add at least one duration.`);
    if (rows.length > 12) throw new Error(`${name}: at most 12 durations.`);
    const plans = {};
    rows.forEach((r) => {
      const h = Number(r.hours);
      if (r.hours === '' || !Number.isInteger(h) || h < 1 || h > 720) {
        throw new Error(`${name}: duration must be a whole number from 1 to 720 hours.`);
      }
      if (plans[String(h)]) throw new Error(`${name}: ${h} hours is listed twice.`);
      const cp = Number(r.checkpoints);
      if (r.checkpoints === '' || !Number.isInteger(cp) || cp < 1 || cp > 10) {
        throw new Error(`${name} ${h} hours: checkpoints must be 1 to 10.`);
      }
      plans[String(h)] = { enabled: r.enabled, checkpoints: cp, discord: r.discord };
    });
    out.plans[id] = plans;
  });
  const cpMode = form.checkpoint.mode;
  if (cpMode !== 'auto' && cpMode !== 'lootlabs') throw new Error('Invalid checkpoint mode.');
  out.checkpoint = { mode: cpMode, kysUrl: normKys(form.checkpoint.kysUrl) };
  if (!PROVIDERS.some(({ id }) => out.providers[id].enabled)) throw new Error('At least one provider must stay enabled.');
  return out;
}

const typeOf = (k) => (String(k?.type || '').toLowerCase() === 'premium' ? 'premium' : 'free');
const isLifetime = (d) => new Date(d).getFullYear() >= 2099;
const isActiveKey = (k, now) => isLifetime(k.expiresAt) || new Date(k.expiresAt).getTime() > now;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function remaining(expiresAt, now = Date.now()) {
  const t = new Date(expiresAt).getTime();
  if (Number.isNaN(t)) return '—';
  if (isLifetime(expiresAt)) return 'Lifetime';
  const ms = t - now;
  if (ms <= 0) return 'Expired';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${plural(d, 'day')} ${plural(h, 'hr')} left`;
  if (h > 0) return `${plural(h, 'hr')} ${m % 60} min left`;
  return `${Math.max(m, 1)} min left`;
}

function fmtDate(expiresAt) {
  if (isLifetime(expiresAt)) return 'Never';
  return new Date(expiresAt).toLocaleString('en-US', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

const nf = new Intl.NumberFormat('en-US');
const pad = (n) => String(n).padStart(2, '0');
function toLocalInput(value) {
  const x = new Date(value);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
}

const deviceMax = (k) => (k.maxDevices ?? 1);
const deviceText = (k) => `${k.deviceCount ?? 0}/${deviceMax(k) === 0 ? '∞' : deviceMax(k)}`;

function sortKeys(list, field, order) {
  const dir = order === 'asc' ? 1 : -1;
  const val = (k) => {
    if (field === 'key') return String(k.key || '').toLowerCase();
    if (field === 'type') return typeOf(k) === 'premium' ? 1 : 0;
    if (field === 'deviceCount') return k.deviceCount ?? 0;
    if (field === 'expiresAt') return new Date(k.expiresAt).getTime();
    if (field === 'createdAt') return k.createdAt ? new Date(k.createdAt).getTime() : null;
    return 0;
  };
  return [...list].sort((a, b) => {
    const x = val(a); const y = val(b);
    if (x === null || y === null) return 0;
    if (x < y) return -1 * dir;
    if (x > y) return 1 * dir;
    return String(a.key).localeCompare(String(b.key));
  });
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */
const ICONS = {
  menu: 'M3 12h18M3 6h18M3 18h18',
  close: 'M18 6L6 18M6 6l12 12',
  grid: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  key: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  refresh: 'M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35',
  edit: 'M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z',
  trash: 'M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M10 11v6M14 11v6',
  reset: 'M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10',
  up: 'M12 19V5M5 12l7-7 7 7',
  down: 'M12 5v14M19 12l-7 7-7-7',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  ext: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3',
};

function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* 3D helpers (CSS 3D + SVG, no dependencies)                          */
/* ------------------------------------------------------------------ */
function Tilt({ fx, className = '', style, i = 0, children }) {
  const ref = useRef(null);
  const setVars = (rx, ry) => {
    if (!ref.current) return;
    ref.current.style.setProperty('--rx', `${rx}deg`);
    ref.current.style.setProperty('--ry', `${ry}deg`);
  };
  const move = (e) => {
    if (!fx.enabled || !fx.tilt || e.pointerType !== 'mouse' || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width - 0.5;
    const py = (e.clientY - r.top) / r.height - 0.5;
    const max = 2 + fx.intensity * 0.1;
    setVars((-py * max).toFixed(2), (px * max).toFixed(2));
  };
  return (
    <section
      ref={ref} className={`${className} tilt rise`} style={{ '--i': i, ...style }}
      onPointerMove={move} onPointerLeave={() => setVars(0, 0)}
    >
      {children}
    </section>
  );
}

function Cube({ size = 24, speed = 50, className = '' }) {
  return (
    <div
      className={`cube3 ${className}`}
      style={{ '--s': `${size}px`, '--d': `${Math.max(4, 40 - speed * 0.34)}s` }}
      aria-hidden="true"
    >
      <i /><i /><i /><i /><i /><i />
    </div>
  );
}

function Scene3D({ fx }) {
  if (!fx.enabled || !fx.scene) return null;
  return (
    <div className="scene" aria-hidden="true" style={{ opacity: 0.25 + (fx.intensity / 100) * 0.6 }}>
      {SCENE.map((c, i) => (
        <div key={i} className="scene-item" style={{ left: c.l, top: c.t }}>
          <Cube size={c.s} speed={fx.speed * c.d} className={i % 2 ? 'gold' : ''} />
        </div>
      ))}
    </div>
  );
}

function Particles({ fx, dark }) {
  const ref = useRef(null);
  const live = useRef({ speed: fx.speed, dark });
  live.current = { speed: fx.speed, dark };

  useEffect(() => {
    if (!fx.particles) return undefined;
    const cv = ref.current;
    if (!cv) return undefined;
    const ctx = cv.getContext('2d');
    const reduce = !fx.forceMotion && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const LINK = 120;
    const mouse = { x: -9999, y: -9999 };
    let w = 0; let h = 0; let raf = 0; let pts = [];

    const build = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.max(12, Math.round(Math.min(170, (w * h) / 14000) * (fx.density / 50)));
      pts = Array.from({ length: n }, () => ({
        x: Math.random() * w, y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.8, vy: (Math.random() - 0.5) * 0.8,
        r: Math.random() * 1.6 + 0.7, gold: Math.random() < 0.22,
      }));
    };

    const frame = (animate) => {
      const { speed, dark: isDark } = live.current;
      const k = animate ? 0.3 + speed / 50 : 0;
      const dot = isDark ? ['rgba(185,168,255,.85)', 'rgba(240,180,41,.85)'] : ['rgba(108,76,245,.55)', 'rgba(224,162,27,.65)'];
      const lineRGB = isDark ? '160,140,255' : '108,76,245';
      const lineMax = isDark ? 0.32 : 0.16;
      ctx.clearRect(0, 0, w, h);

      for (const p of pts) {
        p.x += p.vx * k; p.y += p.vy * k;
        if (p.x < -10) p.x = w + 10; else if (p.x > w + 10) p.x = -10;
        if (p.y < -10) p.y = h + 10; else if (p.y > h + 10) p.y = -10;
        const dx = p.x - mouse.x; const dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (animate && d2 < 19600 && d2 > 1) {
          const d = Math.sqrt(d2);
          const f = (140 - d) / 140;
          p.x += (dx / d) * f * 2.2; p.y += (dy / d) * f * 2.2;
        }
      }

      ctx.lineWidth = 1;
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i];
        for (let j = i + 1; j < pts.length; j += 1) {
          const b = pts[j];
          const dx = a.x - b.x; const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < LINK * LINK) {
            ctx.strokeStyle = `rgba(${lineRGB},${((1 - Math.sqrt(d2) / LINK) * lineMax).toFixed(3)})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
        const mx = a.x - mouse.x; const my = a.y - mouse.y;
        const md2 = mx * mx + my * my;
        if (md2 < 22500) {
          ctx.strokeStyle = `rgba(240,180,41,${((1 - Math.sqrt(md2) / 150) * 0.45).toFixed(3)})`;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
        }
      }

      for (const p of pts) {
        ctx.fillStyle = p.gold ? dot[1] : dot[0];
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
      }
    };

    const loop = () => { frame(true); raf = requestAnimationFrame(loop); };
    const start = () => { if (!reduce && !raf) raf = requestAnimationFrame(loop); };
    const stop = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };

    const onMove = (e) => { mouse.x = e.clientX; mouse.y = e.clientY; };
    const onLeave = () => { mouse.x = -9999; mouse.y = -9999; };
    const onResize = () => { build(); if (reduce) frame(false); };
    const onVis = () => { if (document.hidden) stop(); else start(); };

    build();
    if (reduce) frame(false); else start();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [fx.particles, fx.density, fx.forceMotion]);

  if (!fx.particles) return null;
  return <canvas ref={ref} className="particles" aria-hidden="true" />;
}

function CountUp({ value }) {
  const [shown, setShown] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const to = Number(value) || 0;
    const from = prev.current;
    if (from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      prev.current = to; setShown(to); return undefined;
    }
    let raf = 0;
    const t0 = performance.now();
    const step = (t) => {
      const q = Math.min(1, (t - t0) / 800);
      const e = 1 - (1 - q) ** 3;
      setShown(Math.round(from + (to - from) * e));
      if (q < 1) raf = requestAnimationFrame(step); else prev.current = to;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{nf.format(shown)}</>;
}

function Bar3D({ x, y, w, h, color, d = 7 }) {
  const hh = Math.max(h, 1);
  return (
    <g className="grow">
      <polygon points={`${x + w},${y} ${x + w + d},${y - d} ${x + w + d},${y + hh - d} ${x + w},${y + hh}`} fill={color} style={{ filter: 'brightness(.7)' }} />
      <polygon points={`${x},${y} ${x + d},${y - d} ${x + w + d},${y - d} ${x + w},${y}`} fill={color} style={{ filter: 'brightness(1.25)' }} />
      <rect x={x} y={y} width={w} height={hh} rx="2" fill={color} />
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Charts                                                              */
/* ------------------------------------------------------------------ */
function Donut({ segments, centerValue, centerLabel, ariaLabel, d3 }) {
  const R = 52;
  const CIRC = 2 * Math.PI * R;
  const total = segments.reduce((s, x) => s + x.value, 0);

  const ring = () => {
    let offset = 0;
    return (
      <>
        <circle cx="70" cy="70" r={R} fill="none" strokeWidth="16" style={{ stroke: 'var(--track)' }} />
        {total > 0 && segments.map((s) => {
          if (s.value <= 0) return null;
          const len = (s.value / total) * CIRC;
          const dash = Math.max(len - 2, 0.5);
          const el = (
            <circle
              key={s.label} className="seg-draw" cx="70" cy="70" r={R} fill="none" stroke={s.color} strokeWidth="16"
              strokeDasharray={`${dash} ${CIRC - dash}`}
              strokeDashoffset={-offset} transform="rotate(-90 70 70)"
            />
          );
          offset += len;
          return el;
        })}
      </>
    );
  };

  const squash = 'translate(70 70) scale(1 .58) translate(-70 -70)';
  return (
    <svg
      viewBox={d3 ? '0 24 140 96' : '0 0 140 140'} className="donut" role="img" aria-label={ariaLabel}
      style={{ height: d3 ? 96 : 140 }}
    >
      {d3 && [12, 10, 8, 6, 4, 2].map((o) => (
        <g key={o} transform={`translate(0 ${o})`} style={{ filter: 'brightness(.6)' }}>
          <g transform={squash}>{ring()}</g>
        </g>
      ))}
      <g transform={d3 ? squash : undefined}>{ring()}</g>
      <text x="70" y="68" textAnchor="middle" className="donut-num">{centerValue}</text>
      <text x="70" y={d3 ? 84 : 86} textAnchor="middle" className="donut-lbl">{centerLabel}</text>
    </svg>
  );
}

function DonutCard({ title, note, segments, centerValue, centerLabel, fx, i = 0 }) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const d3 = fx.enabled && fx.charts;
  return (
    <Tilt fx={fx} i={i} className="adm-card adm-pad">
      <h3 className="adm-h3">{title}</h3>
      <div className="donut-wrap">
        <Donut
          d3={d3} segments={segments} centerValue={centerValue} centerLabel={centerLabel}
          ariaLabel={`${title}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`}
        />
        <ul className="legend-list">
          {segments.map((s) => (
            <li key={s.label}>
              <i style={{ background: s.color }} />
              <span>{s.label}</span>
              <b>{nf.format(s.value)}</b>
              <em>{total ? Math.round((s.value / total) * 100) : 0}%</em>
            </li>
          ))}
        </ul>
      </div>
      {note && <p className="hint" style={{ margin: '10px 0 0' }}>{note}</p>}
    </Tilt>
  );
}

function niceMax(v) {
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

function FlatBar({ x, y, w, h, color }) {
  return <rect className="grow" x={x} y={y} width={w} height={Math.max(h, 1)} rx="5" fill={color} />;
}

function VisitBars({ groups, d3 }) {
  const D = d3 ? 8 : 0;
  const W = 420; const H = 210; const L = 40; const B = 28; const T = d3 ? 26 : 14;
  const max = niceMax(Math.max(1, ...groups.flatMap((g) => [g.visits, g.unique])));
  const ph = H - B - T;
  const gw = (W - L - 14) / groups.length;
  const bw = Math.min(30, gw / 3);
  const ticks = [0, 0.5, 1].map((f) => Math.round(max * f));
  const Bar = d3 ? Bar3D : FlatBar;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img"
      aria-label={`Visits: ${groups.map((g) => `${g.label} ${g.visits} visits, ${g.unique} unique`).join('; ')}`}>
      {ticks.map((t) => {
        const y = T + ph - (t / max) * ph;
        return (
          <g key={t}>
            <line x1={L} x2={W - 8} y1={y} y2={y} style={{ stroke: 'var(--grid)' }} strokeDasharray={t ? '3 4' : '0'} />
            <text x={L - 8} y={y + 4} textAnchor="end" className="axis">{nf.format(t)}</text>
          </g>
        );
      })}
      {groups.map((g, i) => {
        const cx = L + gw * i + gw / 2;
        const h1 = (g.visits / max) * ph;
        const h2 = (g.unique / max) * ph;
        return (
          <g key={g.label}>
            <Bar x={cx - bw - 4} y={T + ph - h1} w={bw} h={h1} color={C.violet} d={D} />
            <Bar x={cx + 4} y={T + ph - h2} w={bw} h={h2} color={C.gold} d={D} />
            <text x={cx - bw / 2 - 4 + D / 2} y={T + ph - h1 - 6 - D} textAnchor="middle" className="bar-val">{nf.format(g.visits)}</text>
            <text x={cx + bw / 2 + 4 + D / 2} y={T + ph - h2 - 6 - D} textAnchor="middle" className="bar-val">{nf.format(g.unique)}</text>
            <text x={cx} y={H - 8} textAnchor="middle" className="axis">{g.label}</text>
          </g>
        );
      })}
    </svg>
  );
}

function TrendChart({ data }) {
  const W = 640; const H = 210; const L = 40; const B = 28; const T = 14; const Rr = 12;
  const max = niceMax(Math.max(1, ...data.map((d) => d.visits || 0)));
  const pw = W - L - Rr; const ph = H - B - T;
  const x = (i) => L + (data.length === 1 ? pw / 2 : (i / (data.length - 1)) * pw);
  const y = (v) => T + ph - (v / max) * ph;
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.visits || 0)}`).join(' ');
  const uline = data.map((d, i) => `${i ? 'L' : 'M'}${x(i)},${y(d.uniqueVisitors || 0)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${T + ph} L${x(0)},${T + ph} Z`;
  const step = Math.max(1, Math.ceil(data.length / 7));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Daily visits chart">
      {[0, 0.5, 1].map((f) => {
        const v = Math.round(max * f);
        return (
          <g key={f}>
            <line x1={L} x2={W - Rr} y1={y(v)} y2={y(v)} style={{ stroke: 'var(--grid)' }} strokeDasharray={f ? '3 4' : '0'} />
            <text x={L - 8} y={y(v) + 4} textAnchor="end" className="axis">{nf.format(v)}</text>
          </g>
        );
      })}
      <path d={area} fill={C.violet} opacity="0.1" />
      <path d={line} fill="none" stroke={C.violet} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      <path d={uline} fill="none" stroke={C.gold} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {data.map((d, i) => (
        <g key={d.date || i}>
          <circle cx={x(i)} cy={y(d.visits || 0)} r="3.5" fill={C.violet}><title>{`${d.date}: ${d.visits || 0} visits, ${d.uniqueVisitors || 0} unique`}</title></circle>
          {i % step === 0 && (
            <text x={x(i)} y={H - 8} textAnchor="middle" className="axis">
              {new Date(d.date).toLocaleDateString('en-US', { day: '2-digit', month: 'short' })}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

function ExpiryBuckets({ keys, now }) {
  const buckets = useMemo(() => {
    const b = [
      { label: 'Expired', value: 0, color: C.bad },
      { label: '< 1 day', value: 0, color: '#e8743b' },
      { label: '1–7 days', value: 0, color: C.gold },
      { label: '7–30 days', value: 0, color: C.violet },
      { label: '> 30 days', value: 0, color: C.ok },
      { label: 'Lifetime', value: 0, color: C.slate },
    ];
    keys.forEach((k) => {
      if (isLifetime(k.expiresAt)) { b[5].value += 1; return; }
      const d = (new Date(k.expiresAt).getTime() - now) / DAY;
      if (d <= 0) b[0].value += 1;
      else if (d < 1) b[1].value += 1;
      else if (d < 7) b[2].value += 1;
      else if (d < 30) b[3].value += 1;
      else b[4].value += 1;
    });
    return b;
  }, [keys, now]);
  const max = Math.max(1, ...buckets.map((x) => x.value));
  return (
    <ul className="hbars">
      {buckets.map((x) => (
        <li key={x.label}>
          <span>{x.label}</span>
          <div className="hbar-track"><i style={{ width: `${(x.value / max) * 100}%`, background: x.color }} /></div>
          <b>{x.value}</b>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */
const CSS = `
@import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=JetBrains+Mono:wght@500&family=Sora:wght@600;700&display=swap');

.adm{
  --surface:#fff; --surface2:#faf9fd; --hover:#f7f5fb; --track:#ece7f6; --grid:#e5e0ee;
  --slate-bg:#e8e6ef; --slate-fg:#4a4560; --bad-line:#f3c0c0; --bad-soft:#fff8f8;
  --ink:#1c1633; --ink-soft:#2b2250; --paper:#f4f2f8; --card:#fff; --line:#e5e0ee;
  --text:#1f1a33; --muted:#6b6580; --violet:#6c4cf5; --violet-soft:#ece8ff;
  --gold:#8a5a00; --gold-bg:#fdf0cf; --ok:#14733a; --ok-bg:#dcf5e4; --bad:#b4232a; --bad-bg:#fde4e4;
  font-family:'DM Sans',system-ui,-apple-system,'Segoe UI',sans-serif;
  color:var(--text); background:var(--paper); min-height:100vh; line-height:1.45;
}
.adm *{box-sizing:border-box}
.adm button{font:inherit;cursor:pointer}
.adm h1,.adm h2,.adm h3{font-family:'Sora','DM Sans',system-ui,sans-serif;margin:0}
.adm :focus-visible{outline:2px solid var(--violet);outline-offset:2px}
.adm .mono{font-family:'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace;font-weight:500}

/* shell */
.adm-shell{display:flex;min-height:100vh}
.adm-side{width:264px;flex:none;background:var(--ink);color:#cfc8e8;display:flex;flex-direction:column;
  padding:22px 14px 18px;position:fixed;inset:0 auto 0 0;z-index:40;transition:transform .22s ease}
.adm-brand{padding:4px 10px 22px}
.adm-brand b{font-family:'Sora',sans-serif;font-size:22px;color:#fff;letter-spacing:.2px}
.adm-brand span{display:block;font-size:13px;color:#9d95bd;margin-top:2px}
.adm-nav{display:flex;flex-direction:column;gap:4px}
.adm-navbtn{display:flex;align-items:center;gap:12px;width:100%;padding:11px 12px;border:0;border-radius:9px;
  background:transparent;color:#cfc8e8;text-align:left;font-weight:500;transition:background .15s,color .15s}
.adm-navbtn:hover{background:var(--ink-soft);color:#fff}
.adm-navbtn.on{background:var(--ink-soft);color:#fff;box-shadow:inset 3px 0 0 #f0b429}
.adm-navbtn .count{margin-left:auto;font-size:12px;background:#3a2d68;color:#e6e0ff;border-radius:99px;padding:1px 9px}
.adm-side-foot{margin-top:auto;display:flex;flex-direction:column;gap:4px;border-top:1px solid #36295f;padding-top:14px}
.adm-main{flex:1;min-width:0;margin-left:264px;position:relative;z-index:1}
.adm-top{display:none}
.adm-scrim{display:none}
.adm-content{padding:30px 34px 56px;max-width:1240px}

/* header */
.adm-head{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;margin-bottom:22px;flex-wrap:wrap}
.adm-head h1{font-size:26px}
.adm-head p{margin:4px 0 0;color:var(--muted)}
.adm-h3{font-size:15px;margin-bottom:14px}

/* cards & grid */
.adm-card{background:var(--card);border:1px solid var(--line);border-radius:14px}
.adm-pad{padding:20px}
.adm-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:16px}
.kpi{position:relative;overflow:hidden}
.kpi::before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--accent,var(--violet))}
.adm-label{font-size:13px;color:var(--muted);font-weight:500}
.adm-num{font-family:'Sora',sans-serif;font-weight:700;font-size:30px;line-height:1.15;margin-top:4px}
.adm-sub{font-size:13px;color:var(--muted);margin-top:2px}
.adm-grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:16px}
.adm-grid2c{display:grid;grid-template-columns:1.4fr 1fr;gap:16px;margin-bottom:16px}
.donut-wrap{display:flex;align-items:center;gap:18px;flex-wrap:wrap}
.donut{width:140px;height:140px;flex:none}
.donut-num{font-family:'Sora',sans-serif;font-weight:700;font-size:24px;fill:var(--text)}
.donut-lbl{font-size:10.5px;fill:var(--muted)}
.legend-list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:9px;flex:1;min-width:150px}
.legend-list li{display:grid;grid-template-columns:12px 1fr auto 40px;gap:8px;align-items:center;font-size:14px}
.legend-list i{width:12px;height:12px;border-radius:4px}
.legend-list b{font-family:'Sora',sans-serif;font-size:14px}
.legend-list em{font-style:normal;color:var(--muted);font-size:12.5px;text-align:right}
.chart{width:100%;height:auto;display:block}
.chart .axis{font-size:11px;fill:var(--muted)}
.chart .bar-val{font-size:11px;fill:var(--text);font-weight:700}
.chart-legend{display:flex;gap:16px;font-size:13px;color:var(--muted);margin-top:8px}
.chart-legend span{display:inline-flex;align-items:center;gap:6px}
.chart-legend i{width:10px;height:10px;border-radius:3px;display:inline-block}
.hbars{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:11px}
.hbars li{display:grid;grid-template-columns:72px 1fr 28px;gap:10px;align-items:center;font-size:13.5px}
.hbar-track{height:12px;background:var(--track);border-radius:99px;overflow:hidden}
.hbar-track i{display:block;height:100%;border-radius:99px;transition:width .4s ease;min-width:0}
.hbars b{text-align:right;font-family:'Sora',sans-serif;font-size:13px}

/* 3D */
.tilt{transition:transform .18s ease-out, box-shadow .2s}
.fx-on .tilt{transform:perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg));will-change:transform}
.fx-on .tilt:hover{box-shadow:0 18px 40px rgba(108,76,245,.2)}
.scene{position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:0;perspective:900px}
.scene-item{position:absolute;animation:bob 7s ease-in-out infinite alternate}
.scene-item:nth-child(even){animation-duration:9s}
@keyframes bob{from{transform:translateY(-14px)}to{transform:translateY(14px)}}
.cube3{width:var(--s);height:var(--s);position:relative;transform-style:preserve-3d;animation:spin3 var(--d,25s) linear infinite}
.cube3 i{position:absolute;inset:0;border:1.5px solid rgba(108,76,245,.55);background:rgba(108,76,245,.08)}
.cube3.gold i{border-color:rgba(224,162,27,.7);background:rgba(224,162,27,.1)}
.cube3.mini i{border-color:#f0b429;background:rgba(240,180,41,.18)}
.cube3 i:nth-child(1){transform:translateZ(calc(var(--s) / 2))}
.cube3 i:nth-child(2){transform:rotateY(180deg) translateZ(calc(var(--s) / 2))}
.cube3 i:nth-child(3){transform:rotateY(90deg) translateZ(calc(var(--s) / 2))}
.cube3 i:nth-child(4){transform:rotateY(-90deg) translateZ(calc(var(--s) / 2))}
.cube3 i:nth-child(5){transform:rotateX(90deg) translateZ(calc(var(--s) / 2))}
.cube3 i:nth-child(6){transform:rotateX(-90deg) translateZ(calc(var(--s) / 2))}
@keyframes spin3{from{transform:rotateX(-20deg) rotateY(0)}to{transform:rotateX(-20deg) rotateY(360deg)}}
.brandrow{display:flex;align-items:center;gap:14px}
.brandrow .cwrap{perspective:240px;width:30px;height:30px;display:grid;place-items:center;flex:none}
.fxprev{display:grid;place-items:center;height:150px;perspective:500px;background:linear-gradient(135deg,var(--surface2),var(--violet-soft));border-radius:12px;margin-bottom:18px}

/* toolbar */
.adm-tools{display:flex;gap:10px;padding:16px;border-bottom:1px solid var(--line);flex-wrap:wrap;align-items:center}
.adm-search{position:relative;flex:1;min-width:200px}
.adm-search svg{position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted)}
.adm-search .inp{padding-left:38px}
.adm-filters{display:flex;gap:10px 16px;padding:12px 16px;border-bottom:1px solid var(--line);flex-wrap:wrap;align-items:center;background:var(--surface2)}
.fgroup{display:flex;align-items:center;gap:8px}
.fgroup > span{font-size:13px;color:var(--muted);font-weight:500}
.seg.sm button{height:32px;padding:0 13px;font-size:13.5px}
.seg button .n{margin-left:6px;font-size:12px;opacity:.75;font-weight:500}
.sel{height:34px;border:1px solid var(--line);border-radius:9px;background:var(--surface);padding:0 10px;font:inherit;font-weight:500;color:var(--text)}
.sel:focus{border-color:var(--violet);outline:none;box-shadow:0 0 0 3px var(--violet-soft)}
.adm-resultinfo{margin-left:auto;font-size:13px;color:var(--muted)}

/* inputs & buttons */
.inp{width:100%;height:42px;border:1px solid var(--line);border-radius:9px;padding:0 12px;background:var(--surface);color:var(--text);font:inherit}
.inp:focus{border-color:var(--violet);outline:none;box-shadow:0 0 0 3px var(--violet-soft)}
.inp:disabled{background:var(--surface2);color:var(--muted)}
.field{display:flex;flex-direction:column;gap:6px;margin-bottom:18px}
.field > label,.field > .lbl{font-size:14px;font-weight:700}
.hint{font-size:13px;color:var(--muted)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;height:40px;padding:0 15px;border-radius:9px;
  border:1px solid var(--line);background:var(--surface);color:var(--text);font-weight:700;white-space:nowrap;transition:background .15s,border-color .15s;text-decoration:none}
.btn:hover{background:var(--hover)}
.btn:disabled{opacity:.55;cursor:not-allowed}
.btn-primary{background:var(--violet);border-color:var(--violet);color:#fff}
.btn-primary:hover{background:#5a3be0}
.btn-danger{color:var(--bad)}
.btn-danger:hover{background:var(--bad-bg);border-color:var(--bad-line)}
.btn-solid-danger{background:var(--bad);border-color:var(--bad);color:#fff}
.btn-solid-danger:hover{background:#9a1c22}
.btn-sm{height:34px;padding:0 11px;font-size:14px}
.btn-icon{width:34px;padding:0}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.chip{height:32px;padding:0 12px;border-radius:99px;border:1px solid var(--line);background:var(--surface);font-size:13px;font-weight:700;color:var(--text)}
.chip:hover{border-color:var(--violet)}
.chip:disabled{opacity:.5;cursor:not-allowed}
.chip.on{background:var(--violet-soft);border-color:var(--violet);color:var(--violet)}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:9px;overflow:hidden;width:fit-content;background:var(--surface)}
.seg button{height:38px;padding:0 18px;border:0;background:var(--surface);font-weight:700;color:var(--muted)}
.seg button.on{background:var(--violet);color:#fff}
.check{display:flex;align-items:center;gap:10px;font-weight:700;font-size:14px;cursor:pointer}
.check input{width:18px;height:18px;accent-color:var(--violet)}
.range{width:100%;accent-color:var(--violet)}

/* badges */
.badge{display:inline-flex;align-items:center;gap:6px;padding:3px 10px;border-radius:99px;font-size:12.5px;font-weight:700}
.badge.gold{background:var(--gold-bg);color:var(--gold)}
.badge.slate{background:var(--slate-bg);color:var(--slate-fg)}
.badge.ok{background:var(--ok-bg);color:var(--ok)}
.badge.bad{background:var(--bad-bg);color:var(--bad)}
.badge.ok::before,.badge.bad::before{content:'';width:7px;height:7px;border-radius:50%;background:currentColor}

/* table */
.adm-tablewrap{overflow-x:auto}
.adm-table{width:100%;border-collapse:collapse;min-width:860px}
.adm-table th{text-align:left;font-size:13px;font-weight:500;color:var(--muted);padding:6px 16px;border-bottom:1px solid var(--line);background:var(--surface2)}
.th-sort{display:inline-flex;align-items:center;gap:6px;border:0;background:transparent;color:inherit;font-weight:500;height:34px;padding:0;border-radius:6px}
.th-sort:hover{color:var(--violet)}
.th-sort.on{color:var(--violet);font-weight:700}
.adm-table td{padding:14px 16px;border-bottom:1px solid var(--line);vertical-align:middle;font-size:14.5px}
.adm-table tr:last-child td{border-bottom:0}
.adm-table tbody tr:hover{background:var(--surface2)}
.keycell{display:flex;align-items:center;gap:8px}
.keycell .mono{font-size:13px;word-break:break-all}
.subline{font-size:12.5px;color:var(--muted)}
.subline.warn{color:#b45309;font-weight:700}
.devmeter{width:70px;height:6px;background:var(--track);border-radius:99px;overflow:hidden;margin-top:5px}
.devmeter i{display:block;height:100%;background:var(--violet)}
.devmeter i.full{background:#d97706}
.actions{display:flex;gap:6px;justify-content:flex-end}

/* mobile cards */
.adm-cards{display:none}
.kcard{padding:16px;border-bottom:1px solid var(--line)}
.kcard:last-child{border-bottom:0}
.kcard .mono{font-size:13px;word-break:break-all}
.kcard-row{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
.kcard-meta{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.kcard-meta .adm-label{font-size:12.5px}
.kcard-actions{display:flex;gap:8px}
.kcard-actions .btn{flex:1}

.adm-pager{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;border-top:1px solid var(--line);gap:10px}
.adm-empty{padding:44px 20px;text-align:center;color:var(--muted)}
.adm-skeleton{opacity:.55;pointer-events:none;transition:opacity .15s}

/* settings */
.set-tabs{margin-bottom:18px}
.prov-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
.prov-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:16px}
.prov-head h3{font-size:17px;margin:0}
.inrow{display:flex;gap:8px}
.inrow .inp{flex:1;min-width:0}
.codebox{display:flex;align-items:center;gap:8px;background:var(--surface2);border:1px dashed var(--line);border-radius:9px;padding:8px 10px;margin-top:6px}
.codebox code{flex:1;min-width:0;font-family:'JetBrains Mono',ui-monospace,Menlo,Consolas,monospace;font-size:12px;word-break:break-all;color:var(--text)}
.plan-head{display:flex;align-items:center;justify-content:space-between;margin:20px 0 8px}
.plan-head h4{margin:0;font-family:'Sora',sans-serif;font-size:14px}
.plan-row{display:grid;grid-template-columns:92px 92px 1fr auto;gap:10px;align-items:end;padding:12px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:var(--surface)}
.plan-row.off{background:var(--surface2);opacity:.8}
.plan-row .inp{height:38px}
.plan-row .mini-lbl{display:block;font-size:12px;color:var(--muted);font-weight:500;margin-bottom:4px}
.plan-flags{display:flex;gap:14px;flex-wrap:wrap;padding-bottom:9px}
.plan-flags .check{font-size:13px}
.plan-total{font-size:12.5px;color:var(--muted);grid-column:1 / -1;margin-top:-2px}
.src-row{display:grid;grid-template-columns:1fr auto;gap:8px 12px;align-items:end;padding:12px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;background:var(--surface)}
.src-row .mini-lbl{display:block;font-size:12px;color:var(--muted);font-weight:500;margin-bottom:4px}
.stat{display:inline-flex;align-items:center;gap:7px;font-size:12.5px;font-weight:700;color:var(--muted);height:38px;white-space:nowrap}
.stat i{width:9px;height:9px;border-radius:50%;background:var(--muted)}
.stat.up{color:var(--ok)}
.stat.up i{background:var(--ok);box-shadow:0 0 0 3px var(--ok-bg)}
.stat.down{color:var(--bad)}
.stat.down i{background:var(--bad);box-shadow:0 0 0 3px var(--bad-bg)}
@media (max-width:600px){.src-row{grid-template-columns:1fr}}
.savebar{position:sticky;bottom:12px;z-index:20;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  background:var(--ink);color:#fff;border-radius:12px;padding:12px 16px;margin-top:16px;box-shadow:0 8px 24px rgba(28,22,51,.28)}
.savebar span{font-weight:500}
.savebar .btn{height:36px}
.savebar .btn:not(.btn-primary){background:transparent;color:#fff;border-color:#4b3d82}
.savebar .btn:not(.btn-primary):hover{background:var(--ink-soft)}
.fxrow{padding:14px 0;border-bottom:1px solid var(--line)}
.fxrow:last-of-type{border-bottom:0}

/* modal */
.adm-overlay{position:fixed;inset:0;background:rgba(28,22,51,.55);z-index:60;display:flex;align-items:center;justify-content:center;padding:16px}
.adm-overlay.top{z-index:80}
.adm-modal{background:var(--surface);border-radius:16px;width:100%;max-width:540px;max-height:92vh;overflow:auto;display:flex;flex-direction:column}
.adm-modal-head{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid var(--line)}
.adm-modal-head h2{font-size:19px}
.adm-modal-body{padding:22px}
.adm-modal-foot{display:flex;gap:10px;justify-content:flex-end;padding:16px 22px;border-top:1px solid var(--line);background:var(--surface2);position:sticky;bottom:0}
.adm-danger{border:1px solid var(--bad-line);border-radius:12px;padding:14px;background:var(--bad-soft);margin-top:6px}
.adm-danger h3{font-size:14px;margin-bottom:10px;color:var(--bad)}
.adm-danger .row{display:flex;gap:8px;flex-wrap:wrap}
.adm-err{background:var(--bad-bg);color:var(--bad);padding:10px 12px;border-radius:9px;font-size:14px;margin-bottom:16px}
.adm-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}

/* toast */
.adm-toast{position:fixed;right:20px;bottom:20px;z-index:99;background:var(--ink);color:#fff;padding:12px 16px;border-radius:10px;
  font-weight:500;max-width:min(360px,calc(100vw - 32px));box-shadow:0 8px 24px rgba(28,22,51,.28);border-left:4px solid #4ade80}
.adm-toast.bad{border-left-color:#f87171}

/* login */
.adm-login{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:transparent;position:relative;z-index:1}
.adm-login form{width:100%;max-width:400px;background:var(--surface);border-radius:18px;padding:30px}
.adm-login h1{font-size:24px;margin-bottom:4px}
.adm-login p{color:var(--muted);margin:0 0 22px}

/* dark theme */
.adm.dark{
  --paper:#0d0a1c; --card:#171230; --line:#2e2655; --text:#ece8ff; --muted:#a39bc4;
  --violet:#7f62ff; --violet-soft:#2b2160;
  --gold:#f0b429; --gold-bg:#3b2d0c; --ok:#4ade80; --ok-bg:#10301d; --bad:#ff7b84; --bad-bg:#3a1722;
  --surface:#1d1740; --surface2:#150f30; --hover:#251d52; --track:#2a2350; --grid:#2c2552;
  --slate-bg:#2c2655; --slate-fg:#cfc8e8; --bad-line:#5a2634; --bad-soft:#2a1220;
  color-scheme:dark;
  background:radial-gradient(1100px 600px at 85% -10%,rgba(108,76,245,.22),transparent 60%),
    radial-gradient(900px 500px at -10% 110%,rgba(224,162,27,.10),transparent 60%),var(--paper);
  background-attachment:fixed;
}
.adm.dark .adm-card{background:rgba(23,18,48,.74);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.adm.dark .adm-card.tilt:hover{box-shadow:0 18px 44px rgba(0,0,0,.5),0 0 0 1px rgba(127,98,255,.4)}
.adm.dark .adm-side{background:rgba(12,8,28,.92);border-right:1px solid var(--line)}
.adm.dark .adm-overlay{background:rgba(5,3,14,.72)}
.adm.dark .adm-login form{background:rgba(23,18,48,.86);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border:1px solid var(--line)}
.adm.dark .adm-toast{background:#2b2160}
.adm.dark .inp::placeholder{color:#7d75a0}
.adm.dark .btn-primary{color:#fff}
.adm.login-root:not(.dark){background:var(--ink)}
.adm.login-root:not(.dark) .adm-login form{background:#fff}

/* particles + motion */
.particles{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}
.adm-content{animation:viewin .35s ease-out}
@keyframes viewin{from{opacity:0}to{opacity:1}}
.rise{animation:rise .6s cubic-bezier(.2,.7,.2,1) backwards;animation-delay:calc(var(--i,0) * 70ms)}
@keyframes rise{from{opacity:0;translate:0 18px}to{opacity:1;translate:0 0}}
.seg-draw{animation:draw 1s cubic-bezier(.3,.7,.2,1) backwards}
@keyframes draw{from{stroke-dasharray:0 400}}
.grow{transform-box:fill-box;transform-origin:50% 100%;animation:grow .8s cubic-bezier(.2,.8,.2,1) backwards}
@keyframes grow{from{transform:scaleY(0)}}
.hbar-track i{animation:hgrow .8s ease-out backwards}
@keyframes hgrow{from{width:0}}
.btn:active{transform:translateY(1px)}
.adm-navbtn svg{transition:transform .15s}
.adm-navbtn:hover svg{transform:translateX(2px)}

@media (hover:none){.fx-on .tilt{transform:none}}
@media (max-width:1099px){
  .adm-kpis{grid-template-columns:repeat(2,1fr)}
  .adm-grid3{grid-template-columns:1fr 1fr}
  .adm-grid2c{grid-template-columns:1fr}
  .prov-grid{grid-template-columns:1fr}
}
@media (max-width:899px){
  .adm-side{transform:translateX(-100%);box-shadow:0 0 40px rgba(0,0,0,.35)}
  .adm-side.open{transform:none}
  .adm-scrim{display:block;position:fixed;inset:0;background:rgba(28,22,51,.5);z-index:35}
  .adm-main{margin-left:0}
  .adm-top{display:flex;align-items:center;gap:12px;position:sticky;top:0;z-index:30;background:var(--ink);color:#fff;padding:10px 14px}
  .adm-top b{font-family:'Sora',sans-serif;font-size:18px}
  .adm-top button{background:transparent;border:0;color:#fff;width:40px;height:40px;display:grid;place-items:center;border-radius:9px}
  .adm-top button:hover{background:var(--ink-soft)}
  .adm-content{padding:18px 14px 40px}
  .adm-head h1{font-size:22px}
  .adm-tablewrap{display:none}
  .adm-cards{display:block}
  .adm-toast{left:16px;right:16px;bottom:16px;max-width:none}
  .adm-resultinfo{margin-left:0;width:100%}
}
@media (max-width:600px){
  .adm-kpis,.adm-grid3{grid-template-columns:1fr}
  .adm-overlay{align-items:flex-end;padding:0}
  .adm-modal{max-width:none;border-radius:18px 18px 0 0;max-height:94vh}
  .adm-grid2{grid-template-columns:1fr}
  .adm-modal-foot .btn{flex:1}
  .adm-tools .btn-primary{width:100%}
  .fgroup{width:100%;flex-wrap:wrap}
  .plan-row{grid-template-columns:1fr 1fr}
  .plan-flags{grid-column:1 / -1;padding-bottom:0}
  .plan-row .btn{grid-column:1 / -1}
}
@media (prefers-reduced-motion:reduce){
  .adm:not(.force-motion) *{transition:none !important;animation:none !important}
  .adm:not(.force-motion).fx-on .tilt{transform:none !important}
}
`;

/* ------------------------------------------------------------------ */
/* Small components                                                    */
/* ------------------------------------------------------------------ */
function TypeBadge({ type }) {
  return type === 'premium'
    ? <span className="badge gold">Premium</span>
    : <span className="badge slate">Free</span>;
}

function StatusBadge({ active }) {
  return active
    ? <span className="badge ok">Active</span>
    : <span className="badge bad">Expired</span>;
}

function DeviceMeter({ k }) {
  const max = deviceMax(k);
  const used = k.deviceCount ?? 0;
  if (max === 0) return <div className="mono">{deviceText(k)}</div>;
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div>
      <div className="mono">{deviceText(k)}</div>
      <div className="devmeter"><i className={used >= max ? 'full' : ''} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function ExpiryCell({ k, now }) {
  const left = new Date(k.expiresAt).getTime() - now;
  const soon = !isLifetime(k.expiresAt) && left > 0 && left < DAY;
  return (
    <>
      <div>{fmtDate(k.expiresAt)}</div>
      <div className={`subline ${soon ? 'warn' : ''}`}>{remaining(k.expiresAt, now)}</div>
    </>
  );
}

function Modal({ title, onClose, children, footer, top }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={`adm-overlay ${top ? 'top' : ''}`}>
      <div className="adm-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="adm-modal-head">
          <h2>{title}</h2>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        {children}
        {footer}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Premium HWID reset: global limit (Settings) + per-key box (Edit)    */
/* ------------------------------------------------------------------ */

function ResetLimitCard({ apiFetch, notify }) {
  const [val, setVal] = useState('');
  const [base, setBase] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    let off = false;
    apiFetch('/admin/reset-config')
      .then((d) => { if (off) return; const v = String(d.premiumResetLimit); setVal(v); setBase(v); })
      .catch((e) => { if (!off) setErr(e.message || 'Could not load reset limit'); });
    return () => { off = true; };
  }, [apiFetch]);

  const save = async () => {
    const n = Number(val);
    if (val === '' || !Number.isInteger(n) || n < 0 || n > 1000) {
      notify('Reset limit must be a whole number from 0 to 1000.', 'bad');
      return;
    }
    setBusy(true);
    try {
      const d = await apiFetch('/admin/reset-config', { method: 'PUT', body: JSON.stringify({ premiumResetLimit: n }) });
      setVal(String(d.premiumResetLimit)); setBase(String(d.premiumResetLimit));
      notify('Reset limit saved');
    } catch (e) {
      notify(e.message, 'bad');
    }
    setBusy(false);
  };

  return (
    <section className="adm-card adm-pad" style={{ marginBottom: 16 }}>
      <div className="prov-head">
        <h3>Premium HWID reset limit</h3>
      </div>
      {err && <div className="adm-err" role="alert">{err}</div>}
      <div className="field" style={{ marginBottom: 8 }}>
        <label htmlFor="reset-limit">Max resets per Premium key</label>
        <div className="inrow">
          <input
            id="reset-limit" type="number" min="0" max="1000" step="1" className="inp"
            value={val} onChange={(e) => setVal(e.target.value)}
          />
          <button type="button" className="btn btn-primary" onClick={save} disabled={busy || val === base || val === ''}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </div>
        <span className="hint">
          Applies to every Premium key unless a key has its own limit (Edit key). 0 turns resets off.
          Free keys can never reset. Each reset needs Discord verification.
        </span>
      </div>
    </section>
  );
}

function ResetInfoBox({ item, apiFetch, notify }) {
  const [info, setInfo] = useState(null);
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await apiFetch(`/admin/keys/${item.id}/reset-info`);
      setInfo(d);
      setLimit(d.maxHwidResets === null ? '' : String(d.maxHwidResets));
      setErr('');
    } catch (e) {
      setErr(e.message || 'Could not load reset info');
    }
  }, [apiFetch, item.id]);

  useEffect(() => { load(); }, [load]);

  const patch = async (body, okMsg) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/keys/${item.id}/reset-info`, { method: 'PATCH', body: JSON.stringify(body) });
      notify(okMsg);
      await load();
    } catch (e) {
      notify(e.message, 'bad');
    }
    setBusy(false);
  };

  const saveLimit = () => {
    if (limit.trim() === '') return patch({ maxHwidResets: null }, 'Using the global limit');
    const n = Number(limit);
    if (!Number.isInteger(n) || n < 0 || n > 1000) { notify('Limit must be a whole number from 0 to 1000.', 'bad'); return undefined; }
    return patch({ maxHwidResets: n }, 'Reset limit saved');
  };

  if (err) return <div className="adm-err" role="alert">{err}</div>;
  if (!info) return <p className="hint">Loading reset info…</p>;
  if (!info.premium) return <p className="hint">HWID reset is only available for Premium keys.</p>;

  return (
    <div className="field">
      <span className="lbl">HWID reset (Premium)</span>
      <span className="hint">
        Used {info.hwidResetCount} of {info.effectiveLimit}
        {info.maxHwidResets === null ? ` (global limit ${info.globalLimit})` : ' (custom limit for this key)'}
        {' · '}Discord: {info.discordId ? info.discordId : 'not linked yet'}
      </span>
      <div className="inrow" style={{ marginTop: 6 }}>
        <input
          className="inp" type="number" min="0" max="1000" step="1" placeholder={`Global (${info.globalLimit})`}
          value={limit} onChange={(e) => setLimit(e.target.value)} aria-label="Reset limit for this key"
        />
        <button type="button" className="btn" onClick={saveLimit} disabled={busy}>Save limit</button>
      </div>
      <span className="hint">Leave empty to follow the global limit.</span>
      <div className="chips">
        <button type="button" className="chip" disabled={busy || !info.hwidResetCount} onClick={() => patch({ resetCount: true }, 'Reset counter cleared')}>
          Clear reset counter
        </button>
        <button type="button" className="chip" disabled={busy || !info.discordId} onClick={() => patch({ unlinkDiscord: true }, 'Discord unlinked')}>
          Unlink Discord
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Modal: edit key                                                     */
/* ------------------------------------------------------------------ */
function EditKeyModal({ item, onClose, onSave, onReset, onDelete, apiFetch, notify }) {
  const life0 = isLifetime(item.expiresAt);
  const type0 = typeOf(item);
  const [form, setForm] = useState(() => ({
    keyString: item.key,
    type: type0,
    maxDevices: String(item.maxDevices ?? 1),
    lifetime: life0,
    expiresLocal: toLocalInput(life0 ? Date.now() + 30 * DAY : item.expiresAt),
  }));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const addDays = (n) => {
    const cur = new Date(form.expiresLocal).getTime();
    const base = Math.max(Number.isNaN(cur) ? 0 : cur, Date.now());
    set({ lifetime: false, expiresLocal: toLocalInput(base + n * DAY) });
  };

  const preview = form.lifetime ? 'Lifetime' : remaining(new Date(form.expiresLocal));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const body = {};

    const name = form.keyString.trim();
    if (name !== item.key) {
      if (!NAME_RE.test(name)) return setErr('Key name must be 4–64 characters: letters, numbers, - and _.');
      body.keyString = name;
    }
    if (form.type !== type0) body.type = form.type;

    const max = Number(form.maxDevices);
    if (form.maxDevices === '' || !Number.isInteger(max) || max < 0 || max > 9999) {
      return setErr('Device limit must be a whole number from 0 to 9999.');
    }
    if (max !== (item.maxDevices ?? 1)) body.maxDevices = max;

    if (form.lifetime) {
      if (!life0) body.expiresAt = LIFETIME_ISO;
    } else {
      const d = new Date(form.expiresLocal);
      if (Number.isNaN(d.getTime())) return setErr('Invalid expiry date.');
      if (life0 || Math.abs(d.getTime() - new Date(item.expiresAt).getTime()) > 60000) {
        body.expiresAt = d.toISOString();
      }
    }

    if (!Object.keys(body).length) return onClose();

    setBusy(true);
    try {
      await onSave(item.id, body);
    } catch (e2) {
      setErr(e2.message || 'Could not save changes');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Edit key"
      onClose={onClose}
      footer={
        <div className="adm-modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="edit-key-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      }
    >
      <form id="edit-key-form" className="adm-modal-body" onSubmit={submit}>
        {err && <div className="adm-err" role="alert">{err}</div>}

        <div className="field">
          <label htmlFor="ek-name">Key name</label>
          <input
            id="ek-name" className="inp mono" value={form.keyString} spellCheck={false}
            onChange={(e) => set({ keyString: e.target.value })}
          />
          <span className="hint">Renaming a key invalidates the old name. Let the owner know.</span>
        </div>

        <div className="field">
          <span className="lbl">Type</span>
          <div className="seg" role="group" aria-label="Key type">
            <button type="button" className={form.type === 'premium' ? 'on' : ''} onClick={() => set({ type: 'premium' })}>Premium</button>
            <button type="button" className={form.type === 'free' ? 'on' : ''} onClick={() => set({ type: 'free' })}>Free</button>
          </div>
        </div>

        <div className="field">
          <label htmlFor="ek-dev">Device limit (HWID)</label>
          <input
            id="ek-dev" type="number" min="0" max="9999" step="1" className="inp"
            value={form.maxDevices} onChange={(e) => set({ maxDevices: e.target.value })}
          />
          <div className="chips">
            {[1, 2, 3, 5].map((n) => (
              <button type="button" key={n} className={`chip ${form.maxDevices === String(n) ? 'on' : ''}`} onClick={() => set({ maxDevices: String(n) })}>{plural(n, 'device')}</button>
            ))}
            <button type="button" className={`chip ${form.maxDevices === '0' ? 'on' : ''}`} onClick={() => set({ maxDevices: '0' })}>Unlimited</button>
          </div>
          <span className="hint">Currently used: {item.deviceCount ?? 0}. Enter 0 for unlimited.</span>
        </div>

        <div className="field">
          <label htmlFor="ek-exp">Valid until</label>
          <input
            id="ek-exp" type="datetime-local" className="inp" disabled={form.lifetime}
            value={form.expiresLocal} onChange={(e) => set({ expiresLocal: e.target.value })}
          />
          <div className="chips">
            <button type="button" className="chip" onClick={() => addDays(1)}>+1 day</button>
            <button type="button" className="chip" onClick={() => addDays(7)}>+7 days</button>
            <button type="button" className="chip" onClick={() => addDays(30)}>+30 days</button>
          </div>
          <label className="check" style={{ marginTop: 10 }}>
            <input type="checkbox" checked={form.lifetime} onChange={(e) => set({ lifetime: e.target.checked })} />
            Lifetime (never expires)
          </label>
          <span className="hint">Time left: <b>{preview}</b></span>
        </div>

        <ResetInfoBox item={item} apiFetch={apiFetch} notify={notify} />

        <div className="adm-danger">
          <h3>Other actions</h3>
          <div className="row">
            <button type="button" className="btn btn-sm" onClick={() => onReset(item)}><Icon name="reset" size={16} /> Reset HWID</button>
            <button type="button" className="btn btn-sm btn-danger" onClick={() => onDelete(item)}><Icon name="trash" size={16} /> Delete key</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Modal: create key                                                   */
/* ------------------------------------------------------------------ */
function CreateKeyModal({ onClose, onCreate }) {
  const [form, setForm] = useState(EMPTY_KEY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const name = form.keyString.trim();
    if (!name) return setErr('Key name is required.');
    if (!NAME_RE.test(name)) return setErr('Key name must be 4–64 characters: letters, numbers, - and _.');
    const dur = Number(form.durationHours);
    const max = Number(form.maxDevices);
    if (!Number.isFinite(dur) || dur < 1) return setErr('Duration must be at least 1 hour.');
    if (form.maxDevices === '' || !Number.isInteger(max) || max < 0 || max > 9999) {
      return setErr('Device limit must be a whole number from 0 to 9999.');
    }
    setBusy(true);
    try {
      await onCreate({ ...form, keyString: name, durationHours: dur, maxDevices: max });
    } catch (e2) {
      setErr(e2.message || 'Could not create key');
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add key"
      onClose={onClose}
      footer={
        <div className="adm-modal-foot">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" form="create-key-form" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save key'}
          </button>
        </div>
      }
    >
      <form id="create-key-form" className="adm-modal-body" onSubmit={submit}>
        {err && <div className="adm-err" role="alert">{err}</div>}

        <div className="field">
          <label htmlFor="ck-name">Key name</label>
          <input
            id="ck-name" className="inp mono" placeholder="EXAMPLE-KEY-123" value={form.keyString}
            spellCheck={false} onChange={(e) => set({ keyString: e.target.value })}
          />
        </div>

        <div className="field">
          <span className="lbl">Type</span>
          <div className="seg" role="group" aria-label="Key type">
            <button type="button" className={form.type === 'premium' ? 'on' : ''} onClick={() => set({ type: 'premium' })}>Premium</button>
            <button type="button" className={form.type === 'free' ? 'on' : ''} onClick={() => set({ type: 'free' })}>Free</button>
          </div>
        </div>

        <div className="adm-grid2">
          <div className="field">
            <label htmlFor="ck-dur">Duration (hours)</label>
            <input
              id="ck-dur" type="number" min="1" className="inp" value={form.durationHours}
              onChange={(e) => set({ durationHours: e.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="ck-dev">Device limit</label>
            <input
              id="ck-dev" type="number" min="0" step="1" className="inp" value={form.maxDevices}
              onChange={(e) => set({ maxDevices: e.target.value })}
            />
          </div>
        </div>

        <div className="chips" style={{ marginTop: -6 }}>
          {[[24, '1 day'], [168, '7 days'], [720, '30 days'], [LIFETIME_HOURS, 'Lifetime']].map(([h, label]) => (
            <button
              type="button" key={h}
              className={`chip ${Number(form.durationHours) === h ? 'on' : ''}`}
              onClick={() => set({ durationHours: h })}
            >{label}</button>
          ))}
        </div>
        <p className="hint" style={{ marginTop: 12 }}>
          Device limit: 1 for a single person, 5 if the key may be used on 5 devices, 0 for unlimited.
        </p>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Settings: website status + checkpoint source (main KYS + backup)    */
/* ------------------------------------------------------------------ */
function StatusPill({ s, busy }) {
  if (!s) return <span className="stat"><i />{busy ? 'Checking…' : 'Unknown'}</span>;
  return s.up
    ? <span className="stat up"><i />UP · {s.ms} ms</span>
    : <span className="stat down"><i />DOWN{s.status ? ' · ' + s.status : s.error ? ' · ' + s.error : ''}</span>;
}

function SourceCard({ cp, onCp, lootLink, onLootLink, status, busy, onCheck }) {
  const by = (id) => ((status && status.items) || []).find((x) => x.id === id);
  const last = status && status.checkedAt ? ' · last check ' + new Date(status.checkedAt).toLocaleTimeString('en-US') : '';
  return (
    <section className="adm-card adm-pad" style={{ marginBottom: 16 }}>
      <div className="prov-head">
        <h3>LootLabs checkpoint source</h3>
        <button type="button" className="btn btn-sm" onClick={onCheck} disabled={busy}>
          <Icon name="refresh" size={14} /> {busy ? 'Checking…' : 'Check status'}
        </button>
      </div>

      <div className="field">
        <span className="lbl">Mode</span>
        <div className="seg" role="group" aria-label="Checkpoint mode">
          <button type="button" className={cp.mode === 'auto' ? 'on' : ''} onClick={() => onCp({ mode: 'auto' })}>Auto (KYS, then backup)</button>
          <button type="button" className={cp.mode === 'lootlabs' ? 'on' : ''} onClick={() => onCp({ mode: 'lootlabs' })}>Backup only</button>
        </div>
        <span className="hint">Auto tries KYS first and switches to the backup link when KYS fails. Backup only skips KYS.</span>
      </div>

      <div className="src-row">
        <div>
          <label className="mini-lbl" htmlFor="kys-url">Main · KYS API URL</label>
          <input
            id="kys-url" className="inp mono" spellCheck={false} placeholder="kys.lootlabs.lol"
            value={cp.kysUrl} onChange={(e) => onCp({ kysUrl: e.target.value })}
          />
        </div>
        <StatusPill s={by('kys')} busy={busy} />
      </div>

      <div className="src-row">
        <div>
          <label className="mini-lbl" htmlFor="loot-backup">Backup · LootLabs link</label>
          <input
            id="loot-backup" className="inp mono" spellCheck={false} placeholder="https://…"
            value={lootLink} onChange={(e) => onLootLink(e.target.value)}
          />
        </div>
        <StatusPill s={by('lootlabs')} busy={busy} />
      </div>

      <div className="src-row">
        <div>
          <span className="mini-lbl">Work.ink</span>
          <span className="hint">The link is edited in the Work.ink card below.</span>
        </div>
        <StatusPill s={by('workink')} busy={busy} />
      </div>

      <p className="hint" style={{ margin: '8px 0 0' }}>
        You can type just the host (for example kys.lootlabs.lol); it becomes https://kys.lootlabs.lol/api/v3/links when saved.
        Empty = server default. Status checks the saved addresses and refreshes every minute{last}.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Settings: one provider (link + durations)                           */
/* ------------------------------------------------------------------ */
function ProviderCard({ meta, cfg, rows, onCfg, onRows, onCopy }) {
  const isWork = meta.id === 'workink';
  const linkOk = /^https:\/\/\S{4,300}$/.test(cfg.link.trim());
  const destUrl = `${window.location.origin}/key?checkpoint_success=true&provider=workink&token={TOKEN}`;

  const updateRow = (i, patch) => onRows(rows.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const removeRow = (i) => onRows(rows.filter((_, idx) => idx !== i));
  const addRow = () => {
    const used = new Set(rows.map((r) => Number(r.hours)));
    const next = SUGGESTED_HOURS.find((h) => !used.has(h)) ?? 1;
    onRows([...rows, { hours: String(next), enabled: true, checkpoints: '1', discord: false }]);
  };

  return (
    <section className="adm-card adm-pad">
      <div className="prov-head">
        <h3>{meta.name}</h3>
        <label className="check">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => onCfg({ enabled: e.target.checked })} />
          Enabled
        </label>
      </div>

      <div className="field">
        <label htmlFor={`link-${meta.id}`}>{meta.name} link</label>
        <div className="inrow">
          <input
            id={`link-${meta.id}`} className="inp mono" placeholder="https://…" spellCheck={false}
            value={cfg.link} onChange={(e) => onCfg({ link: e.target.value })}
          />
          {linkOk && (
            <a className="btn btn-icon" href={cfg.link.trim()} target="_blank" rel="noopener noreferrer" aria-label="Open link" title="Open link">
              <Icon name="ext" size={16} />
            </a>
          )}
        </div>
        <span className="hint">
          {isWork
            ? 'Leave empty to use the server default (WORKINK_LINK).'
            : 'Must come from the same LootLabs account as the API key. Leave empty to use the server default (LOOTLABS_LINK).'}
        </span>
      </div>

      {isWork && (
        <>
          <div className="field">
            <label htmlFor="linkid-workink">Link ID (optional)</label>
            <input
              id="linkid-workink" className="inp mono" spellCheck={false}
              value={cfg.linkId} onChange={(e) => onCfg({ linkId: e.target.value })}
            />
            <span className="hint">If filled, tokens from any other Work.ink link are rejected.</span>
          </div>
          <div className="field">
            <span className="lbl">Destination URL for the Work.ink dashboard</span>
            <div className="codebox">
              <code>{destUrl}</code>
              <button type="button" className="btn btn-sm btn-icon" onClick={() => onCopy(destUrl)} aria-label="Copy destination URL"><Icon name="copy" size={15} /></button>
            </div>
            <span className="hint">Paste this into the link&apos;s Destination URL. Work.ink replaces {'{TOKEN}'} after the user finishes.</span>
          </div>
        </>
      )}

      <div className="plan-head">
        <h4>Durations</h4>
        <button type="button" className="btn btn-sm" onClick={addRow} disabled={rows.length >= 12}>
          <Icon name="plus" size={15} /> Add duration
        </button>
      </div>

      {rows.length === 0 && <p className="hint">No durations yet. Add at least one.</p>}

      {rows.map((r, i) => {
        const cp = Number(r.checkpoints);
        const steps = Number.isInteger(cp) && cp >= 1 ? cp + (r.discord ? 1 : 0) : null;
        return (
          <div className={`plan-row ${r.enabled ? '' : 'off'}`} key={i}>
            <div>
              <label className="mini-lbl" htmlFor={`h-${meta.id}-${i}`}>Hours</label>
              <input
                id={`h-${meta.id}-${i}`} type="number" min="1" max="720" step="1" className="inp"
                value={r.hours} onChange={(e) => updateRow(i, { hours: e.target.value })}
              />
            </div>
            <div>
              <label className="mini-lbl" htmlFor={`c-${meta.id}-${i}`}>Checkpoints</label>
              <input
                id={`c-${meta.id}-${i}`} type="number" min="1" max="10" step="1" className="inp"
                value={r.checkpoints} onChange={(e) => updateRow(i, { checkpoints: e.target.value })}
              />
            </div>
            <div className="plan-flags">
              <label className="check">
                <input type="checkbox" checked={r.discord} onChange={(e) => updateRow(i, { discord: e.target.checked })} />
                Discord step
              </label>
              <label className="check">
                <input type="checkbox" checked={r.enabled} onChange={(e) => updateRow(i, { enabled: e.target.checked })} />
                Available
              </label>
            </div>
            <button type="button" className="btn btn-sm btn-icon btn-danger" onClick={() => removeRow(i)} aria-label={`Remove ${r.hours} hour duration`}>
              <Icon name="trash" size={15} />
            </button>
            {steps && <div className="plan-total">Total steps for the user: {steps}{r.discord ? ' (Discord first)' : ''}</div>}
          </div>
        );
      })}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                           */
/* ------------------------------------------------------------------ */
export default function AdminPage() {
  const [token, setToken] = useState(localStorage.getItem('adminToken') || '');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  const [view, setView] = useState('overview');
  const [menuOpen, setMenuOpen] = useState(false);

  // --- STATE BARU BUAT EXECUTOR ---
  const [sysStatus, setSysStatus] = useState(null);
  const [sysBusy, setSysBusy] = useState(false);
  const [sysMsg, setSysMsg] = useState('');

  const [fx, setFx] = useState(loadFx);
  const patchFx = (p) => setFx((f) => {
    const n = { ...f, ...p };
    try { localStorage.setItem(FX_KEY, JSON.stringify(n)); } catch { }
    return n;
  });

  const [sysDark, setSysDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = (e) => setSysDark(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const dark = fx.theme === 'dark' || (fx.theme === 'auto' && sysDark);

  const [settingsTab, setSettingsTab] = useState('links');
  const [srv, setSrv] = useState(null);
  const [srvBase, setSrvBase] = useState('');
  const [srvLoading, setSrvLoading] = useState(false);
  const [srvError, setSrvError] = useState('');
  const [srvBusy, setSrvBusy] = useState(false);

  const [stats, setStats] = useState(null);
  const [allKeys, setAllKeys] = useState([]);
  const [keysLoaded, setKeysLoaded] = useState(false);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [keysError, setKeysError] = useState('');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');

  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortValue, setSortValue] = useState('createdAt:desc');
  const [sortField, sortOrder] = sortValue.split(':');

  const [createOpen, setCreateOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [toast, setToast] = useState(null);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const notify = useCallback((text, kind = 'ok') => setToast({ text, kind, id: Date.now() }), []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const handleLogout = useCallback(() => {
    localStorage.removeItem('adminToken');
    setToken('');
    setStats(null);
    setAllKeys([]);
    setKeysLoaded(false);
    setSrv(null);
    setSrvBase('');
    setSrvError('');
    setMenuOpen(false);
  }, []);

  const apiFetch = useCallback(async (path, options = {}) => {
    const res = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'x-admin-token': token,
        'x-client-id': getClientId(),
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      handleLogout();
      throw new Error('Session expired. Please sign in again.');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Request failed');
    return data;
  }, [token, handleLogout]);

  // Fungsi Fetch Status Sistem (Executor)
  const loadSysStatus = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiFetch('/system/status'); 
      setSysStatus(data);
      setSysMsg(data.message || '');
    } catch (err) {
      console.error(err);
    }
  }, [token, apiFetch]);

  // Fungsi Update Status (Executor)
      const updateSysStatus = async (status) => {
    setSysBusy(true);
    try {
      await apiFetch('/system/control', { 
        method: 'POST', 
        body: JSON.stringify({ status, message: sysMsg }) 
      });
      notify(`System status updated to ${status}`);
      await loadSysStatus();
    } catch (err) {
      notify(err.message, 'bad');
    }
    setSysBusy(false);
  };

  const loadSysStatus = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiFetch('/system/status'); 
      setSysStatus(data);
      setSysMsg(data.message || '');
    } catch (err) {
      console.error(err);
    }
  }, [token, apiFetch]);

  const loadSysStatus = useCallback(async () => {
    if (!token) return;
    try {
      const data = await apiFetch('/system/status'); 
      setSysStatus(data);
      setSysMsg(data.message || '');
    } catch (err) {
      console.error(err);
    }
  }, [token, apiFetch]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const res = await fetch(`${API}/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Wrong password');
      localStorage.setItem('adminToken', data.token);
      setToken(data.token);
      setPassword('');
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoginBusy(false);
    }
  };

  const loadStats = useCallback(async () => {
    if (!token) return;
    try { setStats(await apiFetch('/admin/stats')); } catch (err) { console.error(err); }
  }, [token, apiFetch]);

  const loadKeys = useCallback(async () => {
    if (!token) return;
    setLoadingKeys(true);
    setKeysError('');
    try {
      const collected = new Map();
      let p = 1;
      let pages = 1;
      do {
        const data = await apiFetch(`/admin/keys?page=${p}&limit=${FETCH_LIMIT}`);
        const batch = Array.isArray(data.keys) ? data.keys : [];
        batch.forEach((k) => collected.set(k.id ?? k.key, k));
        pages = data.totalPages || 1;
        if (!batch.length) break;
        p += 1;
      } while (p <= pages && p <= 200);
      setAllKeys([...collected.values()]);
      setKeysLoaded(true);
    } catch (err) {
      console.error(err);
      setKeysError(err.message || 'Could not load keys');
    } finally {
      setLoadingKeys(false);
    }
  }, [token, apiFetch]);

  const loadSrv = useCallback(async () => {
    if (!token) return;
    setSrvLoading(true);
    setSrvError('');
    try {
      const data = await apiFetch('/admin/settings');
      const f = toForm(data.settings || data);
      setSrv(f);
      setSrvBase(JSON.stringify(f));
    } catch (err) {
      const msg = err.message || 'Could not load settings';
      setSrvError(msg === 'Not found'
        ? `The server answered "Not found" for ${API}/admin/settings. The backend this page talks to does not have the settings routes yet: add them to routes/admin.js, then restart it (local) or redeploy it (Vercel). Also check that API in utils/api points to that same backend.`
        : msg);
    } finally {
      setSrvLoading(false);
    }
  }, [token, apiFetch]);

  const [status, setStatus] = useState(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const loadStatus = useCallback(async (force) => {
    if (!token) return;
    setStatusBusy(true);
    try {
      setStatus(await apiFetch('/admin/provider-status' + (force ? '?force=1' : '')));
    } catch (err) {
      console.error(err);
    } finally {
      setStatusBusy(false);
    }
  }, [token, apiFetch]);

  useEffect(() => {
    if (!token || view !== 'settings' || settingsTab !== 'links') return undefined;
    loadStatus(false);
    const t = setInterval(() => loadStatus(false), 60000);
    return () => clearInterval(t);
  }, [token, view, settingsTab, loadStatus]);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(searchInput.trim().toLowerCase()); setPage(1); }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (token) { loadStats(); loadKeys(); }
  }, [token, loadStats, loadKeys]);

  useEffect(() => {
    if (token && view === 'settings' && !srv && !srvLoading && !srvError) loadSrv();
    if (token && view === 'executor') loadSysStatus();
  }, [token, view, srv, srvLoading, srvError, loadSrv, loadSysStatus]);

  const refreshAll = () => { loadStats(); loadKeys(); };

  const premiumCount = useMemo(() => allKeys.filter((k) => typeOf(k) === 'premium').length, [allKeys]);
  const freeCount = allKeys.length - premiumCount;
  const activeCount = useMemo(() => allKeys.filter((k) => isActiveKey(k, now)).length, [allKeys, now]);

  const filtered = useMemo(() => {
    let list = allKeys;
    if (search) {
      list = list.filter((k) => `${k.key || ''} ${k.ownerName || ''}`.toLowerCase().includes(search));
    }
    if (typeFilter !== 'all') list = list.filter((k) => typeOf(k) === typeFilter);
    if (statusFilter !== 'all') list = list.filter((k) => (statusFilter === 'active') === isActiveKey(k, now));
    return sortKeys(list, sortField, sortOrder);
  }, [allKeys, search, typeFilter, statusFilter, sortField, sortOrder, now]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageKeys = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const changeFilter = (setter) => (v) => { setter(v); setPage(1); };
  const toggleSort = (field) => {
    setPage(1);
    setSortValue((cur) => {
      const [f, o] = cur.split(':');
      if (f === field) return `${field}:${o === 'asc' ? 'desc' : 'asc'}`;
      return `${field}:${field === 'key' || field === 'expiresAt' ? 'asc' : 'desc'}`;
    });
  };
  const resetFilters = () => {
    setTypeFilter('all'); setStatusFilter('all'); setSortValue('createdAt:desc');
    setSearchInput(''); setSearch(''); setPage(1);
  };
  const filtersDirty = typeFilter !== 'all' || statusFilter !== 'all' || sortValue !== 'createdAt:desc' || search !== '';

  const handleCreate = async (payload) => {
    await apiFetch('/admin/keys', { method: 'POST', body: JSON.stringify(payload) });
    setCreateOpen(false);
    refreshAll();
    notify('Key created');
  };

  const handleSaveEdit = async (id, body) => {
    await apiFetch(`/admin/keys/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    setEditItem(null);
    refreshAll();
    notify('Changes saved');
  };

  const askReset = (k) => setConfirm({
    title: 'Reset HWID?',
    message: `All devices locked to key ${k.key} will be removed. The owner can sign in again from a new device.`,
    label: 'Reset HWID',
    danger: false,
    run: async () => {
      await apiFetch(`/admin/keys/${k.id}/reset-hwid`, { method: 'POST' });
      refreshAll();
      notify('HWID reset');
    },
  });

  const askDelete = (k) => setConfirm({
    title: 'Delete key?',
    message: `Key ${k.key} will be permanently deleted and cannot be restored.`,
    label: 'Delete key',
    danger: true,
    run: async () => {
      await apiFetch(`/admin/keys/${k.id}`, { method: 'DELETE' });
      setEditItem(null);
      refreshAll();
      notify('Key deleted');
    },
  });

  const runConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    try { await confirm.run(); } catch (err) { notify(err.message, 'bad'); }
    setConfirmBusy(false);
    setConfirm(null);
  };

  const copyText = async (text, label = 'Copied') => {
    try { await navigator.clipboard.writeText(text); notify(label); }
    catch { notify('Could not copy', 'bad'); }
  };
  const copyKey = (text) => copyText(text, 'Key copied');

  const patchProvider = (id, patch) => setSrv((s) => ({ ...s, providers: { ...s.providers, [id]: { ...s.providers[id], ...patch } } }));
  const setRows = (id, rows) => setSrv((s) => ({ ...s, plans: { ...s.plans, [id]: rows } }));
  const srvDirty = !!srv && JSON.stringify(srv) !== srvBase;

  const saveSrv = async () => {
    let payload;
    try { payload = toPayload(srv); } catch (e) { notify(e.message, 'bad'); return; }
    setSrvBusy(true);
    try {
      const data = await apiFetch('/admin/settings', { method: 'PUT', body: JSON.stringify(payload) });
      const f = toForm(data.settings || data);
      setSrv(f);
      setSrvBase(JSON.stringify(f));
      notify('Settings saved');
      loadStatus(true);
    } catch (e) {
      notify(e.message, 'bad');
    }
    setSrvBusy(false);
  };

  const discardSrv = () => {
    try { setSrv(JSON.parse(srvBase)); } catch { loadSrv(); }
  };

  const go = (v) => { 
    setView(v); 
    setMenuOpen(false); 
    if (v === 'executor') loadSysStatus(); 
  };

  if (!token) {
    return (
      <div className={`adm login-root ${dark ? 'dark' : ''} ${fx.forceMotion ? 'force-motion' : ''}`}>
        <style>{CSS}</style>
        <Particles fx={fx} dark />
        <div className="adm-login">
          <form onSubmit={handleLogin}>
            <h1>BokHUB Admin</h1>
            <p>Sign in to manage keys.</p>
            <div className="field">
              <label htmlFor="pw">Password</label>
              <input
                id="pw" type="password" className="inp" autoComplete="current-password"
                value={password} onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            {loginError && <div className="adm-err" role="alert">{loginError}</div>}
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={loginBusy}>
              {loginBusy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const total = keysLoaded ? allKeys.length : (stats?.keys?.total || 0);
  const active = keysLoaded ? activeCount : (stats?.keys?.active || 0);
  const expired = Math.max(0, total - active);
  const activePct = total ? Math.round((active / total) * 100) : 0;
  const charts3d = fx.enabled && fx.charts;

  const visitGroups = [
    { label: 'Today', visits: stats?.today?.visits || 0, unique: stats?.today?.uniqueVisitors || 0 },
    { label: 'This week', visits: stats?.week?.visits || 0, unique: stats?.week?.uniqueVisitors || 0 },
    { label: 'This month', visits: stats?.month?.visits || 0, unique: stats?.month?.uniqueVisitors || 0 },
  ];
  const daily = Array.isArray(stats?.daily) ? stats.daily.filter((d) => d && d.date) : [];

  const renderSortTh = (field, label, style) => (
    <th style={style} aria-sort={sortField === field ? (sortOrder === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`th-sort ${sortField === field ? 'on' : ''}`} onClick={() => toggleSort(field)}>
        {label}
        {sortField === field && <Icon name={sortOrder === 'asc' ? 'up' : 'down'} size={14} />}
      </button>
    </th>
  );

  return (
    <div className={`adm ${dark ? 'dark' : ''} ${fx.enabled ? 'fx-on' : ''} ${fx.forceMotion ? 'force-motion' : ''}`}>
      <style>{CSS}</style>
      <Particles fx={fx} dark={dark} />
      <Scene3D fx={fx} />

      <div className="adm-shell">
        <aside className={`adm-side ${menuOpen ? 'open' : ''}`} aria-label="Main menu">
          <div className="adm-brand">
            <div className="brandrow">
              {fx.enabled && fx.brand && (
                <div className="cwrap"><Cube size={22} speed={fx.speed} className="mini" /></div>
              )}
              <div>
                <b>BokHUB</b>
                <span>Admin panel</span>
              </div>
            </div>
          </div>
          <nav className="adm-nav">
            <button className={`adm-navbtn ${view === 'overview' ? 'on' : ''}`} onClick={() => go('overview')}>
              <Icon name="grid" /> Overview
            </button>
            <button className={`adm-navbtn ${view === 'keys' ? 'on' : ''}`} onClick={() => go('keys')}>
              <Icon name="key" /> Keys
              {total > 0 && <span className="count">{nf.format(total)}</span>}
            </button>
            <button className={`adm-navbtn ${view === 'settings' ? 'on' : ''}`} onClick={() => go('settings')}>
              <Icon name="sliders" /> Settings
            </button>
            {/* TOMBOL TAB EXECUTOR BARU */}
            <button className={`adm-navbtn ${view === 'executor' ? 'on' : ''}`} onClick={() => go('executor')}>
              <Icon name="sliders" /> Executor
            </button>
          </nav>
          <div className="adm-side-foot">
            <button className="adm-navbtn" onClick={() => { refreshAll(); setMenuOpen(false); }}>
              <Icon name="refresh" /> Refresh data
            </button>
            <button className="adm-navbtn" onClick={handleLogout}>
              <Icon name="logout" /> Sign out
            </button>
          </div>
        </aside>
        {menuOpen && <div className="adm-scrim" onClick={() => setMenuOpen(false)} />}

        <div className="adm-main">
          <header className="adm-top">
            <button onClick={() => setMenuOpen(true)} aria-label="Open menu"><Icon name="menu" size={22} /></button>
            <b>BokHUB</b>
          </header>

          <main className="adm-content" key={view}>
            {view === 'overview' && (
              <>
                <div className="adm-head">
                  <div>
                    <h1>Overview</h1>
                    <p>Key health and site traffic.</p>
                  </div>
                  <button className="btn" onClick={refreshAll}><Icon name="refresh" size={16} /> Refresh</button>
                </div>

                <div className="adm-kpis">
                  <Tilt fx={fx} i={0} className="adm-card adm-pad kpi" style={{ '--accent': C.violet }}>
                    <div className="adm-label">Total keys</div>
                    <div className="adm-num"><CountUp value={total} /></div>
                    <div className="adm-sub">{nf.format(premiumCount)} premium · {nf.format(freeCount)} free</div>
                  </Tilt>
                  <Tilt fx={fx} i={1} className="adm-card adm-pad kpi" style={{ '--accent': C.ok }}>
                    <div className="adm-label">Active keys</div>
                    <div className="adm-num"><CountUp value={active} /></div>
                    <div className="adm-sub">{activePct}% still valid</div>
                  </Tilt>
                  <Tilt fx={fx} i={2} className="adm-card adm-pad kpi" style={{ '--accent': C.bad }}>
                    <div className="adm-label">Expired keys</div>
                    <div className="adm-num"><CountUp value={expired} /></div>
                    <div className="adm-sub">Delete or extend them</div>
                  </Tilt>
                  <Tilt fx={fx} i={3} className="adm-card adm-pad kpi" style={{ '--accent': C.gold }}>
                    <div className="adm-label">Get Key clicks today</div>
                    <div className="adm-num"><CountUp value={stats?.today?.getKeyClicks || 0} /></div>
                    <div className="adm-sub">People who started a free key</div>
                  </Tilt>
                </div>

                <div className="adm-grid3">
                  <DonutCard
                    fx={fx}
                    i={4}
                    title="Key status"
                    centerValue={`${activePct}%`}
                    centerLabel="active"
                    segments={[
                      { label: 'Active', value: active, color: C.ok },
                      { label: 'Expired', value: expired, color: C.bad },
                    ]}
                  />
                  <DonutCard
                    fx={fx}
                    i={5}
                    title="Key type"
                    centerValue={nf.format(premiumCount + freeCount)}
                    centerLabel="keys"
                    segments={[
                      { label: 'Premium', value: premiumCount, color: C.gold },
                      { label: 'Free', value: freeCount, color: C.slate },
                    ]}
                  />
                  <Tilt fx={fx} i={6} className="adm-card adm-pad">
                    <h3 className="adm-h3">Time remaining</h3>
                    <ExpiryBuckets keys={allKeys} now={now} />
                    <p className="hint" style={{ margin: '12px 0 0' }}>Across all {nf.format(allKeys.length)} keys.</p>
                  </Tilt>
                </div>

                <div className={daily.length > 1 ? 'adm-grid2c' : ''}>
                  <Tilt fx={fx} i={7} className="adm-card adm-pad" style={daily.length > 1 ? undefined : { marginBottom: 16 }}>
                    <h3 className="adm-h3">Site visits</h3>
                    <VisitBars groups={visitGroups} d3={charts3d} />
                    <div className="chart-legend">
                      <span><i style={{ background: C.violet }} /> Visits</span>
                      <span><i style={{ background: C.gold }} /> Unique visitors</span>
                    </div>
                  </Tilt>
                  {daily.length > 1 && (
                    <Tilt fx={fx} i={8} className="adm-card adm-pad">
                      <h3 className="adm-h3">Daily trend</h3>
                      <TrendChart data={daily} />
                      <div className="chart-legend">
                        <span><i style={{ background: C.violet }} /> Visits</span>
                        <span><i style={{ background: C.gold }} /> Unique visitors</span>
                      </div>
                    </Tilt>
                  )}
                </div>

                <button className="btn btn-primary" onClick={() => go('keys')}>Manage keys</button>
              </>
            )}

            {view === 'keys' && (
              <>
                <div className="adm-head">
                  <div>
                    <h1>Keys</h1>
                    <p>Search, filter by type, sort, and edit expiry, device limit and key name.</p>
                  </div>
                </div>

                <section className="adm-card">
                  <div className="adm-tools">
                    <div className="adm-search">
                      <Icon name="search" size={16} />
                      <input
                        className="inp" placeholder="Search keys or owners…" value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)} aria-label="Search keys"
                      />
                    </div>
                    <button className="btn btn-primary" onClick={() => setCreateOpen(true)}>
                      <Icon name="plus" size={16} /> Add key
                    </button>
                  </div>

                  <div className="adm-filters">
                    <div className="fgroup" role="group" aria-label="Filter by type">
                      <span>Type</span>
                      <div className="seg sm">
                        {[['all', 'All', allKeys.length], ['premium', 'Premium', premiumCount], ['free', 'Free', freeCount]].map(([v, l, n]) => (
                          <button key={v} type="button" className={typeFilter === v ? 'on' : ''} onClick={() => changeFilter(setTypeFilter)(v)}>
                            {l}<span className="n">{n}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="fgroup" role="group" aria-label="Filter by status">
                      <span>Status</span>
                      <div className="seg sm">
                        {[['all', 'All'], ['active', 'Active'], ['expired', 'Expired']].map(([v, l]) => (
                          <button key={v} type="button" className={statusFilter === v ? 'on' : ''} onClick={() => changeFilter(setStatusFilter)(v)}>{l}</button>
                        ))}
                      </div>
                    </div>
                    <div className="fgroup">
                      <label htmlFor="sortsel"><span>Sort by</span></label>
                      <select id="sortsel" className="sel" value={sortValue} onChange={(e) => { setSortValue(e.target.value); setPage(1); }}>
                        {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </div>
                    {filtersDirty && (
                      <button type="button" className="btn btn-sm" onClick={resetFilters}><Icon name="close" size={14} /> Reset</button>
                    )}
                    <span className="adm-resultinfo" aria-live="polite">
                      {nf.format(filtered.length)} of {nf.format(allKeys.length)} keys
                    </span>
                  </div>

                  {keysError && <div className="adm-err" role="alert" style={{ margin: 16 }}>{keysError}</div>}

                  {pageKeys.length === 0 ? (
                    <div className="adm-empty">
                      {loadingKeys && !keysLoaded
                        ? 'Loading keys…'
                        : filtersDirty
                          ? 'No keys match your search or filters.'
                          : 'No keys yet. Add your first key with the button above.'}
                    </div>
                  ) : (
                    <div className={loadingKeys ? 'adm-skeleton' : ''}>
                      <div className="adm-tablewrap">
                        <table className="adm-table">
                          <thead>
                            <tr>
                              {renderSortTh('key', 'Key')}
                              {renderSortTh('type', 'Type')}
                              <th>Status</th>
                              {renderSortTh('deviceCount', 'Devices')}
                              {renderSortTh('expiresAt', 'Expires')}
                              <th style={{ textAlign: 'right' }}>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageKeys.map((k) => (
                              <tr key={k.id ?? k.key}>
                                <td>
                                  <div className="keycell">
                                    <span className="mono">{k.key}</span>
                                    <button className="btn btn-sm btn-icon" onClick={() => copyKey(k.key)} aria-label="Copy key"><Icon name="copy" size={15} /></button>
                                  </div>
                                  {k.ownerName && <div className="subline">{k.ownerName}</div>}
                                </td>
                                <td><TypeBadge type={typeOf(k)} /></td>
                                <td><StatusBadge active={isActiveKey(k, now)} /></td>
                                <td><DeviceMeter k={k} /></td>
                                <td><ExpiryCell k={k} now={now} /></td>
                                <td>
                                  <div className="actions">
                                    <button className="btn btn-sm btn-primary" onClick={() => setEditItem(k)}><Icon name="edit" size={15} /> Edit</button>
                                    <button className="btn btn-sm btn-icon" onClick={() => askReset(k)} aria-label="Reset HWID" title="Reset HWID"><Icon name="reset" size={15} /></button>
                                    <button className="btn btn-sm btn-icon btn-danger" onClick={() => askDelete(k)} aria-label="Delete key" title="Delete key"><Icon name="trash" size={15} /></button>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="adm-cards">
                        {pageKeys.map((k) => (
                          <article className="kcard" key={k.id ?? k.key}>
                            <div className="keycell">
                              <span className="mono">{k.key}</span>
                              <button className="btn btn-sm btn-icon" onClick={() => copyKey(k.key)} aria-label="Copy key"><Icon name="copy" size={15} /></button>
                            </div>
                            <div className="kcard-row">
                              <TypeBadge type={typeOf(k)} />
                              <StatusBadge active={isActiveKey(k, now)} />
                            </div>
                            <div className="kcard-meta">
                              <div>
                                <div className="adm-label">Devices</div>
                                <DeviceMeter k={k} />
                              </div>
                              <div>
                                <div className="adm-label">Expires</div>
                                <ExpiryCell k={k} now={now} />
                              </div>
                            </div>
                            <div className="kcard-actions">
                              <button className="btn btn-primary" onClick={() => setEditItem(k)}><Icon name="edit" size={16} /> Edit</button>
                              <button className="btn" onClick={() => askReset(k)}><Icon name="reset" size={16} /> Reset</button>
                              <button className="btn btn-danger btn-icon" style={{ flex: '0 0 44px' }} onClick={() => askDelete(k)} aria-label="Delete key"><Icon name="trash" size={16} /></button>
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="adm-pager">
                    <span className="adm-sub">Page {safePage} of {totalPages}</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-sm" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Previous</button>
                      <button className="btn btn-sm" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>Next</button>
                    </div>
                  </div>
                </section>
              </>
            )}

            {view === 'settings' && (
              <>
                <div className="adm-head">
                  <div>
                    <h1>Settings</h1>
                    <p>Checkpoint links and durations for the key system, and the look of this panel.</p>
                  </div>
                </div>

                <div className="seg set-tabs" role="group" aria-label="Settings section">
                  <button type="button" className={settingsTab === 'links' ? 'on' : ''} onClick={() => setSettingsTab('links')}>
                    Links &amp; durations
                  </button>
                  <button type="button" className={settingsTab === 'fx' ? 'on' : ''} onClick={() => setSettingsTab('fx')}>Appearance</button>
                </div>

                {settingsTab === 'links' && (
                  <>
                    <ResetLimitCard apiFetch={apiFetch} notify={notify} />
                    {srvError && (
                      <div className="adm-err" role="alert">
                        {srvError}
                        <div style={{ marginTop: 8 }}>
                          <button className="btn btn-sm" onClick={() => { setSrvError(''); }}><Icon name="refresh" size={14} /> Try again</button>
                        </div>
                      </div>
                    )}
                    {!srv && !srvError && <div className="adm-empty">Loading settings…</div>}
                    {srv && (
                      <>
                        <SourceCard
                          cp={srv.checkpoint}
                          onCp={(p) => setSrv((s) => ({ ...s, checkpoint: { ...s.checkpoint, ...p } }))}
                          lootLink={srv.providers.lootlabs.link}
                          onLootLink={(v) => patchProvider('lootlabs', { link: v })}
                          status={status}
                          busy={statusBusy}
                          onCheck={() => loadStatus(true)}
                        />
                        <div className="prov-grid">
                          {PROVIDERS.map((meta) => (
                            <ProviderCard
                              key={meta.id}
                              meta={meta}
                              cfg={srv.providers[meta.id]}
                              rows={srv.plans[meta.id]}
                              onCfg={(patch) => patchProvider(meta.id, patch)}
                              onRows={(rows) => setRows(meta.id, rows)}
                              onCopy={(t) => copyText(t, 'URL copied')}
                            />
                          ))}
                        </div>
                        <p className="hint" style={{ marginTop: 14 }}>
                          Changes apply to new key sessions. Keys already in progress keep the Discord step and checkpoint count they started with.
                          The server may take up to 15 seconds to pick up a change.
                        </p>
                        {srvDirty && (
                          <div className="savebar" role="status">
                            <span>You have unsaved changes.</span>
                            <div style={{ display: 'flex', gap: 8 }}>
                              <button className="btn" onClick={discardSrv} disabled={srvBusy}>Discard</button>
                              <button className="btn btn-primary" onClick={saveSrv} disabled={srvBusy}>
                                {srvBusy ? 'Saving…' : 'Save settings'}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}

                {settingsTab === 'fx' && (
                  <section className="adm-card adm-pad" style={{ maxWidth: 640 }}>
                    <div className="fxprev" aria-hidden="true">
                      {fx.enabled ? <Cube size={64} speed={fx.speed} /> : <span className="hint">3D is off</span>}
                    </div>

                    <div className="fxrow">
                      <span style={{ fontWeight: 700, fontSize: 14, display: 'block', marginBottom: 8 }}>Theme</span>
                      <div className="seg" role="group" aria-label="Theme">
                        {[['dark', 'Dark'], ['light', 'Light'], ['auto', 'Match system']].map(([v, l]) => (
                          <button key={v} type="button" className={fx.theme === v ? 'on' : ''} onClick={() => patchFx({ theme: v })}>{l}</button>
                        ))}
                      </div>
                    </div>

                    <div className="fxrow">
                      <label className="check">
                        <input type="checkbox" checked={fx.particles} onChange={(e) => patchFx({ particles: e.target.checked })} />
                        Particle background
                      </label>
                      <span className="hint">Drifting dots that link up and move away from your cursor.</span>
                    </div>

                    <div className="fxrow">
                      <label className="check">
                        <input type="checkbox" checked={fx.forceMotion} onChange={(e) => patchFx({ forceMotion: e.target.checked })} />
                        Always animate (ignore system &quot;reduce motion&quot;)
                      </label>
                      <span className="hint">Turn this on if the particles stay still. Your system may have animations switched off.</span>
                    </div>

                    <div className="fxrow">
                      <label htmlFor="fx-den" style={{ fontWeight: 700, fontSize: 14 }}>Particle amount: {fx.density}%</label>
                      <input
                        id="fx-den" type="range" min="10" max="100" className="range" disabled={!fx.particles}
                        value={fx.density} onChange={(e) => patchFx({ density: Number(e.target.value) })}
                      />
                    </div>

                    <div className="fxrow">
                      <label className="check">
                        <input type="checkbox" checked={fx.enabled} onChange={(e) => patchFx({ enabled: e.target.checked })} />
                        Enable 3D effects
                      </label>
                      <span className="hint">Master switch. Saved in this browser only.</span>
                    </div>

                    {[
                      ['tilt', 'Tilting cards', 'Cards lean toward the cursor. Mouse devices only.'],
                      ['charts', '3D charts', 'Extruded bars and a thick donut.'],
                      ['scene', 'Floating cubes in the background', 'Slow rotating cubes behind the content.'],
                      ['brand', 'Cube next to the logo', 'A small spinning cube in the sidebar.'],
                    ].map(([k, label, hint]) => (
                      <div className="fxrow" key={k}>
                        <label className="check">
                          <input type="checkbox" checked={fx[k]} disabled={!fx.enabled} onChange={(e) => patchFx({ [k]: e.target.checked })} />
                          {label}
                        </label>
                        <span className="hint">{hint}</span>
                      </div>
                    ))}

                    <div className="fxrow">
                      <label htmlFor="fx-int" style={{ fontWeight: 700, fontSize: 14 }}>Strength: {fx.intensity}%</label>
                      <input
                        id="fx-int" type="range" min="0" max="100" className="range" disabled={!fx.enabled}
                        value={fx.intensity} onChange={(e) => patchFx({ intensity: Number(e.target.value) })}
                      />
                      <span className="hint">Controls card tilt angle and how visible the background cubes are.</span>
                    </div>

                    <div className="fxrow">
                      <label htmlFor="fx-spd" style={{ fontWeight: 700, fontSize: 14 }}>Animation speed: {fx.speed}%</label>
                      <input
                        id="fx-spd" type="range" min="0" max="100" className="range" disabled={!fx.enabled}
                        value={fx.speed} onChange={(e) => patchFx({ speed: Number(e.target.value) })}
                      />
                    </div>

                    <button className="btn" style={{ marginTop: 8 }} onClick={() => patchFx({ ...FX_DEFAULT })}>
                      <Icon name="reset" size={16} /> Reset to defaults
                    </button>
                  </section>
                )}
              </>
            )}

            {view === 'executor' && (
              <>
                <div className="adm-head">
                  <div>
                    <h1>Executor Control</h1>
                    <p>Manage maintenance mode, force updates, and GitHub releases.</p>
                  </div>
                  <button className="btn" onClick={loadSysStatus} disabled={sysBusy}>
                    <Icon name="refresh" size={16} /> Refresh
                  </button>
                </div>

                <div className="adm-grid2c">
                  <section className="adm-card adm-pad">
                    <h3 className="adm-h3">System Status</h3>
                    <div className="field">
                      <label>Message to Users</label>
                      <input 
                        className="inp" 
                        value={sysMsg} 
                        onChange={(e) => setSysMsg(e.target.value)} 
                        placeholder="E.g., Server maintenance in 5 minutes."
                      />
                    </div>
                    
                    <div style={{ display: 'flex', gap: '10px', marginTop: '20px', flexWrap: 'wrap' }}>
                      <button 
                        className={`btn ${sysStatus?.status === 'RUNNING' ? 'btn-primary' : ''}`} 
                        onClick={() => updateSysStatus('RUNNING')} disabled={sysBusy}
                      >
                        Set Running
                      </button>
                      <button 
                        className={`btn ${sysStatus?.status === 'MAINTENANCE' ? 'btn-solid-danger' : 'btn-danger'}`} 
                        onClick={() => updateSysStatus('MAINTENANCE')} disabled={sysBusy}
                      >
                        Set Maintenance
                      </button>
                      <button 
                        className={`btn ${sysStatus?.status === 'RESTART' ? 'btn-primary' : ''}`} 
                        style={{ background: sysStatus?.status === 'RESTART' ? '#e0a21b' : '', color: sysStatus?.status === 'RESTART' ? '#000' : '' }}
                        onClick={() => updateSysStatus('RESTART')} disabled={sysBusy}
                      >
                        Force Update (Restart)
                      </button>
                    </div>
                  </section>

                  <section className="adm-card adm-pad">
                    <h3 className="adm-h3">GitHub Latest Release</h3>
                    {sysStatus ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div>
                          <div className="adm-label">Current Version</div>
                          <div className="mono" style={{ fontSize: '18px', fontWeight: 'bold' }}>{sysStatus.githubLatestVersion || 'Unknown'}</div>
                        </div>
                        <div>
                          <div className="adm-label">Download URL</div>
                          <div className="mono" style={{ fontSize: '12px', wordBreak: 'break-all', color: 'var(--violet)' }}>
                            {sysStatus.downloadUrl || 'Not available'}
                          </div>
                        </div>
                        <div>
                          <div className="adm-label">Current Status</div>
                          <span className={`badge ${sysStatus.status === 'RUNNING' ? 'ok' : sysStatus.status === 'MAINTENANCE' ? 'bad' : 'gold'}`}>
                            {sysStatus.status}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="hint">Click Refresh to load system status.</p>
                    )}
                  </section>
                </div>

                <p className="hint" style={{ marginTop: '20px' }}>
                  <b>Maintenance:</b> Users will get a popup saying the server is down and the app will close.<br/>
                  <b>Force Update:</b> Users will get a popup forcing them to download the latest ZIP from GitHub. The app will close and restart automatically.
                </p>
              </>
            )}
          </main>
        </div>
      </div>

      {createOpen && <CreateKeyModal onClose={() => setCreateOpen(false)} onCreate={handleCreate} />}
      {editItem && (
        <EditKeyModal
          key={editItem.id ?? editItem.key}
          item={editItem}
          onClose={() => setEditItem(null)}
          onSave={handleSaveEdit}
          onReset={askReset}
          onDelete={askDelete}
          apiFetch={apiFetch}
          notify={notify}
        />
      )}
      {confirm && (
        <div className="adm-overlay top">
          <div className="adm-modal" role="alertdialog" aria-modal="true" aria-label={confirm.title} style={{ maxWidth: 440 }}>
            <div className="adm-modal-body">
              <h2 style={{ fontSize: 19, marginBottom: 8 }}>{confirm.title}</h2>
              <p style={{ margin: 0, color: 'var(--muted)' }}>{confirm.message}</p>
            </div>
            <div className="adm-modal-foot">
              <button className="btn" onClick={() => setConfirm(null)} disabled={confirmBusy}>Cancel</button>
              <button className={`btn ${confirm.danger ? 'btn-solid-danger' : 'btn-primary'}`} onClick={runConfirm} disabled={confirmBusy}>
                {confirmBusy ? 'Working…' : confirm.label}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div key={toast.id} className={`adm-toast ${toast.kind === 'bad' ? 'bad' : ''}`} role="status">{toast.text}</div>}
    </div>
  );
}