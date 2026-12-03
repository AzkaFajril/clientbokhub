import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { API } from '../utils/api';

/* ---------- themes (same as Navbar / HomePage / PremiumPage) ---------- */
const THEMES = {
  emerald: { bg: '#050806', card: '#0d1a13', border: '#1e3a2b', accent: '#8bff5e', accent2: '#4ade80', muted: '#9ca3af' },
  violet: { bg: '#090713', card: '#151022', border: '#33245c', accent: '#a78bfa', accent2: '#ec4899', muted: '#aaa0bd' },
  ocean: { bg: '#041014', card: '#08202a', border: '#164e63', accent: '#22d3ee', accent2: '#60a5fa', muted: '#94a3b8' },
  sunset: { bg: '#120806', card: '#21100a', border: '#7c2d12', accent: '#fb923c', accent2: '#facc15', muted: '#c4a48f' },
};

const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const getClientId = () => {
  let id = store.get('bokhub_client_id');
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    store.set('bokhub_client_id', id);
  }
  return id;
};
const headers = { 'Content-Type': 'application/json', 'x-client-id': getClientId() };

/* hasil redirect dari Discord (?reset=...) */
const RESULTS = {
  ok: { ok: true, msg: 'Device reset successfully! Sign in again from your new device.' },
  notjoined: { msg: 'You must join our Discord server first, then try again.' },
  notowner: { msg: 'This key is linked to a different Discord account. Use the Discord account that owns it.' },
  limit: { msg: 'Reset limit reached for this key.' },
  notlocked: { msg: 'This key is not locked to any device yet.' },
  expired: { msg: 'This key has expired.' },
  error: { msg: 'Discord verification failed. Please try again.' },
};

/* ---------- icons ---------- */
const Svg = ({ className = 'w-4 h-4', children, sw = 2 }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);
const CheckIcon = ({ className = 'w-4 h-4' }) => <Svg className={className} sw={3}><path d="M5 13l4 4L19 7" /></Svg>;
const RefreshIcon = ({ className = 'w-4 h-4' }) => (
  <Svg className={className}><path d="M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" /></Svg>
);
const KeyIcon = ({ className = 'w-4 h-4' }) => (
  <Svg className={className}><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3m-3 3l3 3m-5-1l2 2" /></Svg>
);

/* ---------- styles ---------- */
const CSS = `
@keyframes bhFadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes bhPop{from{opacity:0;transform:translate(-50%,-12px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
@keyframes bhGlow{0%,100%{opacity:.35}50%{opacity:.7}}
@keyframes bhSpin{to{transform:rotate(360deg)}}
.bh-fade{animation:bhFadeUp .35s ease both}
.bh-toast{animation:bhPop .28s cubic-bezier(.2,.9,.3,1.2) both}
.bh-orb{animation:bhGlow 7s ease-in-out infinite}
.bh-spin{animation:bhSpin .8s linear infinite}
@media(prefers-reduced-motion:reduce){.bh-fade,.bh-toast,.bh-orb,.bh-spin{animation:none!important}}
`;

export default function ResetPage() {
  const [themeName, setThemeName] = useState(() => store.get('bokhubTheme') || 'emerald');
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const t = THEMES[themeName] || THEMES.emerald;
  const grad = `linear-gradient(135deg, ${t.accent}, ${t.accent2})`;
  const box = { background: t.card, border: `1px solid ${t.border}` };

  /* sync theme with Navbar */
  useEffect(() => {
    const sync = () => setThemeName(store.get('bokhubTheme') || 'emerald');
    window.addEventListener('storage', sync);
    const timer = setInterval(sync, 1000);
    return () => { window.removeEventListener('storage', sync); clearInterval(timer); };
  }, []);

  const showToast = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  /* baca hasil setelah kembali dari Discord */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const r = params.get('reset');
    if (!r) return;
    const res = RESULTS[r] || RESULTS.error;
    if (res.ok) showToast(res.msg);
    else setError(res.msg);
    window.history.replaceState({}, '', window.location.pathname);
  }, []);

  const handleReset = async (e) => {
    e.preventDefault();
    const keyString = keyInput.trim();
    if (!keyString) { setError('Enter the key you want to reset.'); return; }
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`${API}/premium/reset/start`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ keyString }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to start reset.');

      const ok = window.confirm(
        `Reset device for this key?\n${data.remaining} of ${data.limit} resets left.\nYou'll be asked to verify with Discord.`
      );
      if (!ok) { setBusy(false); return; }

      window.location.href = data.redirectUrl; // verifikasi Discord, lalu kembali ke /reset?reset=...
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div
      className="relative min-h-screen text-white overflow-hidden"
      style={{
        background: `radial-gradient(circle at top left, ${t.accent}22, transparent 35%), radial-gradient(circle at bottom right, ${t.accent2}14, transparent 40%), ${t.bg}`,
      }}
    >
      <style>{CSS}</style>

      {/* ambient background */}
      <div className="pointer-events-none absolute inset-0">
        <div className="bh-orb absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full blur-[120px]" style={{ background: `${t.accent}1f` }} />
        <div className="bh-orb absolute top-1/2 -right-32 w-[360px] h-[360px] rounded-full blur-[120px]" style={{ background: `${t.accent2}18`, animationDelay: '-3s' }} />
        <div
          className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.025) 1px, transparent 1px)',
            backgroundSize: '46px 46px',
            maskImage: 'radial-gradient(circle at 50% 0%, black, transparent 70%)',
            WebkitMaskImage: 'radial-gradient(circle at 50% 0%, black, transparent 70%)',
          }}
        />
      </div>

      {toast && (
        <div
          className="bh-toast fixed top-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 backdrop-blur text-xs font-semibold px-4 py-2.5 rounded-xl shadow-[0_16px_50px_rgba(0,0,0,.5)]"
          style={{ ...box, borderColor: `${t.accent}66`, color: t.accent }}
        >
          <span className="grid place-items-center w-5 h-5 rounded-full text-black" style={{ background: t.accent }}>
            <CheckIcon className="w-3 h-3" />
          </span>
          {toast}
        </div>
      )}

      <div className="relative z-10 max-w-2xl mx-auto px-4 py-12 md:py-16">
        {/* HEADER */}
        <header className="bh-fade mb-8 text-center">
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest mb-5"
            style={{ color: t.accent, border: `1px solid ${t.accent}55`, background: `${t.accent}12` }}
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            Device management
          </div>

          <h1 className="text-4xl md:text-5xl font-black tracking-tight mb-3" style={{ lineHeight: 1.12 }}>
            Reset{' '}
            <span
              style={{
                backgroundImage: grad,
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                color: 'transparent',
                display: 'inline-block',
                lineHeight: 1.2,
                paddingBottom: '0.14em',
              }}
            >
              Device
            </span>
          </h1>

          <p className="text-sm leading-relaxed max-w-md mx-auto" style={{ color: t.muted }}>
            Enter your Premium key to unlink it from your old device. You'll verify with Discord first.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full" style={box}>
              <span style={{ color: t.accent2 }}><RefreshIcon className="w-3 h-3" /></span>
              Premium only
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full" style={box}>
              <span style={{ color: t.accent }}><KeyIcon className="w-3 h-3" /></span>
              Free keys can't be reset
            </span>
          </div>
        </header>

        {error && (
          <div className="bh-fade mb-6 flex items-start gap-2.5 text-red-300 text-xs bg-red-500/[0.08] p-3.5 rounded-xl border border-red-500/25">
            <span className="mt-0.5 w-4 h-4 shrink-0 rounded-full bg-red-500/25 grid place-items-center text-[10px] font-bold">!</span>
            <span className="leading-relaxed">{error}</span>
          </div>
        )}

        {/* RESET FORM */}
        <form onSubmit={handleReset} className="bh-fade rounded-2xl p-5" style={box}>
          <h3 className="text-lg font-bold tracking-tight flex items-center gap-2 mb-4">
            <span className="w-1 h-4 rounded-full" style={{ background: t.accent }} />
            Your Key
          </h3>

          <label className="block text-[11px] font-bold uppercase tracking-wider mb-2" style={{ color: t.muted }}>
            Key to reset
          </label>
          <input
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="PREM-XXXXXXXX-XXXXXXXX"
            maxLength={64}
            spellCheck={false}
            autoComplete="off"
            className="w-full font-mono text-sm px-4 py-3 rounded-xl outline-none mb-4"
            style={{ background: '#00000055', border: `1px solid ${t.border}`, color: t.accent2 }}
          />

          <button
            type="submit"
            disabled={busy || !keyInput.trim()}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-black text-black transition-transform hover:-translate-y-0.5 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:translate-y-0"
            style={{ background: grad, boxShadow: `0 12px 34px ${t.accent}26` }}
          >
            {busy ? (
              <span className="bh-spin w-4 h-4 rounded-full inline-block" style={{ border: '2px solid rgba(0,0,0,.25)', borderTopColor: '#000' }} />
            ) : (
              <RefreshIcon className="w-3.5 h-3.5" />
            )}
            {busy ? 'Checking...' : 'Verify with Discord & Reset'}
          </button>
        </form>

        {/* FOOTER NOTE */}
        <div className="bh-fade mt-6 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left" style={box}>
          <p className="text-xs leading-relaxed" style={{ color: t.muted }}>
            Each key has a limited number of resets and is tied to the Discord account that first resets it. Still stuck? Ask on Discord.
          </p>
          <Link
            to="/key"
            className="shrink-0 text-xs font-bold px-4 py-2 rounded-xl transition-colors hover:bg-white/5"
            style={{ border: `1px solid ${t.border}`, color: t.accent }}
          >
            Back to Get Key
          </Link>
        </div>
      </div>
    </div>
  );
}