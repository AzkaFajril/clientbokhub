import { useState, useEffect } from 'react';
import { API } from '../utils/api';

const DISCORD_URL = 'https://discord.gg/8qh4UsmVkx';

/* ---------- themes (same as Navbar / HomePage) ---------- */
const THEMES = {
  emerald: { bg: '#050806', card: '#0d1a13', border: '#1e3a2b', accent: '#8bff5e', accent2: '#4ade80', muted: '#9ca3af' },
  violet: { bg: '#090713', card: '#151022', border: '#33245c', accent: '#a78bfa', accent2: '#ec4899', muted: '#aaa0bd' },
  ocean: { bg: '#041014', card: '#08202a', border: '#164e63', accent: '#22d3ee', accent2: '#60a5fa', muted: '#94a3b8' },
  sunset: { bg: '#120806', card: '#21100a', border: '#7c2d12', accent: '#fb923c', accent2: '#facc15', muted: '#c4a48f' },
};

/* ---------- client id ---------- */
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
const getClientId = () => {
  let id = store.get('bokhub_client_id');
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`;
    store.set('bokhub_client_id', id);
  }
  return id;
};
const headers = { 'Content-Type': 'application/json', 'x-client-id': getClientId() };

/* ---------- data ---------- */
const PLANS = [
  { id: 'weekly', title: '7 days', note: 'For trying it out' },
  { id: 'monthly', title: '30 days', note: 'For regular use' },
  { id: 'lifetime', title: 'Lifetime', note: 'No time limit' },
];
const PLAN_LABEL = { weekly: '7 days', monthly: '30 days', lifetime: 'Lifetime' };

const fmt = (iso) =>
  iso
    ? new Date(iso).toLocaleString('en-US', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '';

/* ---------- icons ---------- */
const Svg = ({ className = 'w-4 h-4', children, sw = 2 }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);
const CheckIcon = ({ className }) => <Svg className={className} sw={3}><path d="M5 13l4 4L19 7" /></Svg>;
const LockIcon = ({ className }) => (
  <Svg className={className}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 018 0v3" />
  </Svg>
);
const BoltIcon = ({ className }) => <Svg className={className}><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" /></Svg>;
const GemIcon = ({ className }) => (
  <Svg className={className}>
    <path d="M6 3h12l4 6-10 12L2 9l4-6z" />
    <path d="M2 9h20M9 3l3 6 3-6M12 21L9 9m3 12l3-12" />
  </Svg>
);
const SparkIcon = ({ className }) => (
  <Svg className={className}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18" />
  </Svg>
);

/* ---------- styles ---------- */
const CSS = `
@keyframes bhFadeUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes bhPop{from{opacity:0;transform:translate(-50%,-12px) scale(.96)}to{opacity:1;transform:translate(-50%,0) scale(1)}}
@keyframes bhGlow{0%,100%{opacity:.35}50%{opacity:.7}}
@keyframes bhShine{0%{transform:translateX(-120%)}100%{transform:translateX(220%)}}
.bh-fade{animation:bhFadeUp .35s ease both}
.bh-toast{animation:bhPop .28s cubic-bezier(.2,.9,.3,1.2) both}
.bh-orb{animation:bhGlow 7s ease-in-out infinite}
.bh-card{background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.015));backdrop-filter:blur(14px)}
.bh-cta{position:relative;overflow:hidden}
.bh-cta::after{content:'';position:absolute;top:0;bottom:0;width:45%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent);transform:translateX(-120%)}
.bh-cta:hover::after{animation:bhShine .85s ease}
.bh-cta:hover{transform:translateY(-1px)}
.bh-row:hover{transform:translateY(-1px)}
@media (prefers-reduced-motion:reduce){.bh-fade,.bh-toast,.bh-orb,.bh-cta::after{animation:none!important}.bh-cta:hover,.bh-row:hover{transform:none}}
`;

export default function PremiumPage() {
  const [themeName, setThemeName] = useState(() => store.get('bokhubTheme') || 'emerald');
  const [plan, setPlan] = useState('monthly');
  const [myKeys, setMyKeys] = useState([]);
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState('');

  const t = THEMES[themeName] || THEMES.emerald;
  const grad = `linear-gradient(135deg, ${t.accent}, ${t.accent2})`;
  const box = { background: t.card, border: `1px solid ${t.border}` };

  /* sync theme with Navbar (same tab + other tabs) */
  useEffect(() => {
    const sync = () => setThemeName(store.get('bokhubTheme') || 'emerald');
    window.addEventListener('storage', sync);
    const timer = setInterval(sync, 1000);
    return () => { window.removeEventListener('storage', sync); clearInterval(timer); };
  }, []);

  const showToast = (m) => {
    setToast(m);
    setTimeout(() => setToast(''), 3000);
  };

  const loadMine = async () => {
    const res = await fetch(`${API}/premium/mine`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    setMyKeys(Array.isArray(data.keys) ? data.keys : []);
  };

  useEffect(() => {
    loadMine()
      .catch(() => { /* ignore on initial load */ })
      .finally(() => setBooting(false));
  }, []);

  const resetDevice = async (key) => {
    setError('');
    try {
      const res = await fetch(`${API}/premium/${encodeURIComponent(key)}/reset-hwid`, {
        method: 'POST',
        headers,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error + (data.nextResetAt ? ` (available again ${fmt(data.nextResetAt)})` : ''));
      }
      await loadMine();
      showToast('Device reset');
    } catch (e) {
      setError(e.message);
    }
  };

  const copy = (text, id) => {
    if (!text) return;
    try { navigator.clipboard.writeText(text); } catch { /* ignore */ }
    setCopied(id);
    setTimeout(() => setCopied(''), 1800);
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
        <div className="bh-orb absolute -top-32 left-1/4 w-[440px] h-[440px] rounded-full blur-[120px]" style={{ background: `${t.accent}1f` }} />
        <div className="bh-orb absolute top-1/2 -right-32 w-[380px] h-[380px] rounded-full blur-[120px]" style={{ background: `${t.accent2}18`, animationDelay: '-3s' }} />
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

      <div className="relative z-10 max-w-4xl mx-auto px-4 py-12 md:py-16">
        {/* HERO */}
        <header className="bh-fade text-center max-w-2xl mx-auto mb-14">
          <div
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest mb-5 border"
            style={{ color: t.accent, borderColor: `${t.accent}55`, background: `${t.accent}12` }}
          >
            <GemIcon className="w-3.5 h-3.5" />
            BOKHUB Premium
          </div>

         <h1 className="text-4xl md:text-6xl font-black tracking-tight mb-4" style={{ lineHeight: 1.12 }}>
  Skip every{' '}
  <span
    style={{
      backgroundImage: grad,
      WebkitBackgroundClip: 'text',
      backgroundClip: 'text',
      WebkitTextFillColor: 'transparent',
      color: 'transparent',
      lineHeight: 1.2,
      paddingBottom: '0.14em',
      display: 'inline-block',
    }}
  >
    checkpoint.
  </span>
</h1>

          <p className="leading-relaxed max-w-lg mx-auto" style={{ color: t.muted }}>
            Get a 7-day, 30-day, or lifetime key. No ads, no extra steps, and access to exclusive scripts.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 mt-6">
            {['No ads', 'No checkpoints', 'Exclusive scripts'].map((x) => (
              <span key={x} className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-3 py-1.5 rounded-full" style={box}>
                <span style={{ color: t.accent }}><CheckIcon className="w-3 h-3" /></span>
                {x}
              </span>
            ))}
          </div>
        </header>

        {/* CHOOSE A PLAN */}
        <section className="bh-fade max-w-2xl mx-auto">
          <div className="text-center mb-6">
            <p className="text-[10px] font-black uppercase tracking-widest mb-2" style={{ color: t.accent }}>Plans</p>
            <h2 className="text-2xl md:text-3xl font-black tracking-tight mb-2">Choose a plan</h2>
            <p className="text-sm leading-relaxed" style={{ color: t.muted }}>
              Premium isn't available directly on the website yet, but you can order it on our Discord server.
            </p>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 mb-6">
            {PLANS.map((p) => {
              const active = plan === p.id;
              const featured = p.id === 'lifetime';
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPlan(p.id)}
                  className="bh-row text-left rounded-2xl p-4 transition-all duration-200 relative"
                  style={{
                    ...box,
                    borderColor: active ? `${t.accent}99` : t.border,
                    background: active ? `linear-gradient(180deg, ${t.accent}14, ${t.card})` : t.card,
                    boxShadow: active ? `0 0 30px ${t.accent}1f` : undefined,
                    transform: active ? 'translateY(-2px)' : undefined,
                  }}
                >
                  {featured && (
                    <span
                      className="absolute -top-2.5 right-3 text-[9px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full text-black"
                      style={{ background: grad }}
                    >
                      One-time
                    </span>
                  )}

                  <div className="flex items-center justify-between mb-3">
                    <span className="text-lg font-black">{p.title}</span>
                    <span
                      className="w-5 h-5 rounded-full border flex items-center justify-center shrink-0"
                      style={
                        active
                          ? { background: t.accent, borderColor: t.accent, color: '#000', boxShadow: `0 0 14px ${t.accent}80` }
                          : { borderColor: 'rgba(255,255,255,.2)' }
                      }
                    >
                      {active && <CheckIcon className="w-3 h-3" />}
                    </span>
                  </div>

                  <p className="text-xs mb-4" style={{ color: t.muted }}>{p.note}</p>

                  <div className="pt-3" style={{ borderTop: `1px solid ${t.border}` }}>
                    <span className="text-base font-black" style={{ color: t.accent }}>Via Discord</span>
                  </div>
                </button>
              );
            })}
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2.5 text-red-300 text-xs bg-red-500/[0.08] p-3.5 rounded-xl border border-red-500/25">
              <span className="mt-0.5 w-4 h-4 shrink-0 rounded-full bg-red-500/25 grid place-items-center text-[10px] font-bold">!</span>
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noreferrer"
            className="bh-cta w-full flex items-center justify-center gap-2 text-black font-black py-3.5 rounded-xl text-sm transition-all duration-200"
            style={{ background: grad, boxShadow: `0 14px 40px ${t.accent}26` }}
          >
            <span className="relative z-10 flex items-center gap-2">
              <BoltIcon className="w-4 h-4" />
              Buy {PLAN_LABEL[plan]} on Discord
            </span>
          </a>

          <p className="text-[11px] mt-3 text-center" style={{ color: t.muted }}>
            Open a ticket on Discord and mention the plan you selected.
          </p>
        </section>

        {/* MY PREMIUM KEYS */}
        {!booting && myKeys.length > 0 && (
          <section className="bh-fade mt-14 max-w-2xl mx-auto">
            <div className="flex items-baseline justify-between mb-4">
              <h3 className="text-lg font-bold tracking-tight flex items-center gap-2">
                <span className="w-1 h-4 rounded-full" style={{ background: t.accent }} />
                Your Premium Keys
              </h3>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ ...box, color: t.muted }}>
                {myKeys.length} {myKeys.length === 1 ? 'key' : 'keys'}
              </span>
            </div>

            <div className="space-y-3">
              {myKeys.map((k) => (
                <div key={k.key} className="rounded-2xl p-4" style={box}>
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <span className="font-mono text-sm break-all select-all font-bold" style={{ color: t.accent }}>
                      {k.key}
                    </span>
                    <button
                      type="button"
                      onClick={() => copy(k.key, k.key)}
                      className="shrink-0 text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-gray-100 px-3 py-1.5 rounded-lg transition-colors"
                    >
                      {copied === k.key ? 'Copied ✓' : 'Copy Key'}
                    </button>
                  </div>

                  <div className="pt-3 grid grid-cols-2 sm:grid-cols-3 gap-3 mb-3" style={{ borderTop: `1px solid ${t.border}` }}>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide font-bold" style={{ color: t.muted }}>Plan</p>
                      <p className="text-xs text-white font-semibold mt-0.5">{PLAN_LABEL[k.plan] || k.plan}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide font-bold" style={{ color: t.muted }}>Owner</p>
                      <p className="text-xs text-white font-semibold mt-0.5 truncate">{k.ownerName}</p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase tracking-wide font-bold" style={{ color: t.muted }}>Valid</p>
                      <p className="text-xs text-white font-semibold mt-0.5">
                        {k.plan === 'lifetime' ? 'Forever' : `until ${fmt(k.expiresAt)}`}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 text-[10px] font-bold px-2.5 py-1 rounded-full"
                      style={
                        k.hwidLocked
                          ? { background: `${t.accent}1a`, color: t.accent }
                          : { background: 'rgba(255,255,255,.06)', color: t.muted }
                      }
                    >
                      <LockIcon className="w-3 h-3" />
                      {k.hwidLocked ? 'LOCKED TO 1 DEVICE' : 'NOT USED YET'}
                    </span>

                    <button
                      type="button"
                      onClick={() => resetDevice(k.key)}
                      disabled={!k.hwidLocked || !!k.nextResetAt}
                      title={k.nextResetAt ? `Can reset again ${fmt(k.nextResetAt)}` : 'Reset device'}
                      className="text-[11px] font-semibold px-3 py-1.5 rounded-lg text-gray-200 hover:bg-white/10 transition-colors disabled:opacity-40 disabled:hover:bg-transparent"
                      style={{ border: `1px solid ${t.border}` }}
                    >
                      Reset device
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* HELP */}
        <div className="bh-fade mt-16 max-w-2xl mx-auto">
          <div className="rounded-2xl p-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left" style={box}>
            <div className="flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl grid place-items-center shrink-0" style={{ background: `${t.accent}14`, border: `1px solid ${t.accent}33`, color: t.accent }}>
                <SparkIcon className="w-4 h-4" />
              </span>
              <div>
                <p className="text-sm font-bold">Questions about Premium?</p>
                <p className="text-[11px] mt-0.5" style={{ color: t.muted }}>Our team replies fast on Discord.</p>
              </div>
            </div>

            <a
              href={DISCORD_URL}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 bg-white/[0.07] hover:bg-white/[0.12] text-white font-semibold py-2.5 px-5 rounded-xl transition-colors text-sm"
              style={{ border: `1px solid ${t.border}` }}
            >
              Ask on Discord
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}