import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { API } from '../utils/api';

const nf = new Intl.NumberFormat('en-US');

/* same palette as HomePage / KeyPage / PremiumPage / ResetPage */
const THEMES = {
  emerald: { bg: '#050806', card: '#0d1a13', border: '#1e3a2b', accent: '#8bff5e', accent2: '#4ade80', hover: '#7be652', muted: '#9ca3af' },
  violet: { bg: '#090713', card: '#151022', border: '#33245c', accent: '#a78bfa', accent2: '#ec4899', hover: '#9775f5', muted: '#aaa0bd' },
  ocean: { bg: '#041014', card: '#08202a', border: '#164e63', accent: '#22d3ee', accent2: '#60a5fa', hover: '#0fc4e0', muted: '#94a3b8' },
  sunset: { bg: '#120806', card: '#21100a', border: '#7c2d12', accent: '#fb923c', accent2: '#facc15', hover: '#f97f22', muted: '#c4a48f' },
};

const DISCORD_URL = '#'; // put your Discord invite link here

const LINKS = [
  ['/', 'Home'],
  ['/key', 'Get Key'],
  ['/premium', 'Premium'],
  ['/reset', 'Reset Device'],
  ['/faq', 'F.A.Q'],
];

/* Works whether API is ".../api" or just the server origin. */
const publicStatsUrl = () => {
  const base = String(API || '').replace(/\/$/, '');
  return /\/api$/.test(base) ? `${base}/public/stats` : `${base}/api/public/stats`;
};

/* #rrggbb -> rgba() so the bar can blend with the page glow */
const alpha = (hex, a) => {
  const h = String(hex).replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
};

export default function Navbar() {
  const [theme, setTheme] = useState(localStorage.getItem('bokhubTheme') || 'emerald');
  const [total, setTotal] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { pathname } = useLocation();

  const t = THEMES[theme] || THEMES.emerald;
  const grad = `linear-gradient(135deg, ${t.accent}, ${t.accent2})`;

  useEffect(() => {
    localStorage.setItem('bokhubTheme', theme);
    const root = document.documentElement;
    root.style.setProperty('--bh-accent', t.accent);
    root.style.setProperty('--bh-accent-hover', t.hover);
    root.style.setProperty('--bh-bg', t.bg);
    root.style.setProperty('--bh-border', t.border);
    /* keeps browser UI / overscroll the same color as the page */
    document.body.style.background = t.bg;
    root.style.colorScheme = 'dark';
  }, [theme, t]);

  useEffect(() => {
    let alive = true;

    async function load() {
      try {
        const res = await fetch(publicStatsUrl());
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!alive) return;
        setTotal(Number(data.totalGetKeyClicks) || 0);
        setFailed(false);
      } catch (e) {
        if (alive) setFailed(true);
      }
    }

    load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  /* subtle depth once the page scrolls */
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  /* close the mobile menu on navigation and on Escape */
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const isActive = (to) => (to === '/' ? pathname === '/' : pathname.startsWith(to));
  const totalText = total !== null ? nf.format(total) : failed ? '—' : '…';

  const themeSelect = (cls) => (
    <select
      value={theme}
      onChange={(e) => setTheme(e.target.value)}
      aria-label="Theme"
      className={`text-xs font-semibold rounded-lg px-2.5 py-1.5 outline-none cursor-pointer transition-colors ${cls}`}
      style={{ background: alpha(t.card, 0.9), border: `1px solid ${t.border}`, color: t.muted }}
    >
      <option value="emerald">Emerald</option>
      <option value="violet">Violet</option>
      <option value="ocean">Ocean</option>
      <option value="sunset">Sunset</option>
    </select>
  );

  return (
    <nav
      className="sticky top-0 z-50 backdrop-blur-xl transition-all duration-300"
      style={{
        background: scrolled
          ? `linear-gradient(180deg, ${alpha(t.bg, 0.92)}, ${alpha(t.bg, 0.78)})`
          : `linear-gradient(180deg, ${alpha(t.bg, 0.75)}, ${alpha(t.bg, 0.35)})`,
        borderBottom: `1px solid ${scrolled ? t.border : alpha(t.border, 0.5)}`,
        boxShadow: scrolled ? `0 10px 40px ${alpha('#000000', 0.45)}` : 'none',
      }}
    >
      {/* thin accent line so the bar reads as part of the theme */}
      <div
        className="absolute inset-x-0 top-0 h-px pointer-events-none"
        style={{ background: `linear-gradient(90deg, transparent, ${alpha(t.accent, 0.55)}, transparent)` }}
      />

      <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link to="/" className="flex items-center gap-2 group">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center font-black text-black text-sm transition-transform group-hover:-translate-y-0.5"
              style={{ background: grad, boxShadow: `0 8px 24px ${alpha(t.accent, 0.28)}` }}
            >
              B
            </div>
            <span className="font-black text-sm tracking-tight">BOKHUB</span>
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {LINKS.map(([to, label]) => {
              const active = isActive(to);
              return (
                <Link
                  key={to}
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className="relative text-sm px-3 py-1.5 rounded-lg transition-all duration-200"
                  style={{
                    color: active ? '#fff' : t.muted,
                    fontWeight: active ? 700 : 500,
                    background: active ? alpha(t.accent, 0.1) : 'transparent',
                    boxShadow: active ? `inset 0 0 0 1px ${alpha(t.accent, 0.28)}` : 'none',
                  }}
                >
                  {label}
                  {active && (
                    <span
                      className="absolute left-3 right-3 -bottom-0.5 h-0.5 rounded-full"
                      style={{ background: grad }}
                    />
                  )}
                </Link>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span
            className="text-xs hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg"
            title="Total Get Key clicks, all time"
            style={{ background: alpha(t.card, 0.7), border: `1px solid ${t.border}`, color: t.muted }}
          >
            {total !== null && !failed && (
              <i className="w-1.5 h-1.5 rounded-full" style={{ background: t.accent, boxShadow: `0 0 8px ${t.accent}` }} />
            )}
            <b className="text-white">{totalText}</b>
            <span className="text-[10px]">Total Get Key</span>
          </span>

          {themeSelect('hidden sm:block')}

          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-black text-xs font-black px-4 py-2 rounded-lg transition-transform hover:-translate-y-0.5"
            style={{ background: grad, boxShadow: `0 10px 28px ${alpha(t.accent, 0.25)}` }}
          >
            Join Discord
          </a>

          <button
            onClick={() => setOpen((v) => !v)}
            className="md:hidden w-8 h-8 grid place-items-center rounded-lg transition-colors"
            style={{ border: `1px solid ${t.border}`, color: t.muted, background: alpha(t.card, 0.7) }}
            aria-label="Menu"
            aria-expanded={open}
          >
            {open ? '✕' : '☰'}
          </button>
        </div>
      </div>

      {open && (
        <div
          className="md:hidden px-4 py-3 flex flex-col gap-1.5"
          style={{ borderTop: `1px solid ${t.border}`, background: alpha(t.bg, 0.96) }}
        >
          {LINKS.map(([to, label]) => {
            const active = isActive(to);
            return (
              <Link
                key={to}
                to={to}
                aria-current={active ? 'page' : undefined}
                className="text-sm px-3 py-2 rounded-lg transition-colors"
                style={{
                  color: active ? t.accent : t.muted,
                  fontWeight: active ? 700 : 500,
                  background: active ? alpha(t.accent, 0.1) : 'transparent',
                }}
              >
                {label}
              </Link>
            );
          })}

          <div className="flex items-center justify-between gap-3 pt-3 mt-1" style={{ borderTop: `1px solid ${t.border}` }}>
            <span className="text-xs" style={{ color: t.muted }}>
              <b className="text-white">{totalText}</b> Total Get Key
            </span>
            {themeSelect('')}
          </div>
        </div>
      )}
    </nav>
  );
}