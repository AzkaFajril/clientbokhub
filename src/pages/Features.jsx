import { useState, useEffect, useCallback, useRef } from 'react';
import { getClientId } from '../utils/clientId';
import { API } from '../utils/api';

const SESSION_KEY = 'bokhubAccountSession';
const ONLINE_MS = 2 * 60 * 1000; // heartbeat tiap ~45 dtk; lewat 2 menit dianggap offline
const PAGES = [['dashboard', 'Dashboard'], ['features', 'Features'], ['accounts', 'Accounts']];

const readStored = () => {
  try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
};
const writeStored = (v) => {
  try {
    if (v) sessionStorage.setItem(SESSION_KEY, v); else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable */ }
};

function takeFromUrl() {
  let token = '';
  let loginError = false;
  try {
    const s = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('s');
    if (s && /^[A-Za-z0-9_.-]{20,600}$/.test(s)) token = s;
    loginError = new URLSearchParams(window.location.search).get('login') === 'error';
    if (window.location.hash || loginError) window.history.replaceState(null, '', window.location.pathname);
  } catch { /* ignore */ }
  return { token, loginError };
}

function timeLeft(k) {
  if (k.lifetime) return 'Lifetime';
  const ms = new Date(k.expiresAt).getTime() - Date.now();
  if (!(ms > 0)) return 'Expired';
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m % 60}m left`;
  return `${Math.max(m, 1)}m left`;
}

function ago(iso, now) {
  const ms = now - new Date(iso).getTime();
  if (!(ms >= 0)) return '—';
  const m = Math.floor(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  return `${Math.floor(h / 24)} d ago`;
}

const perHour = (kills, sec) => (sec >= 60 ? (kills / (sec / 3600)).toFixed(1) : '—');
const isOnline = (a, now) => now - new Date(a.lastSeen).getTime() < ONLINE_MS;

function clock(s) {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

// Sisa detik menuju boss, dihitung mundur dari laporan terakhir script
function bossLeftNow(a, now) {
  const s = a.stats;
  if (!s || !(s.bossLeft >= 0)) return null;
  return Math.max(0, s.bossLeft - Math.floor((now - new Date(a.lastSeen).getTime()) / 1000));
}

export default function Features() {
  const [session, setSession] = useState(readStored);
  const [user, setUser] = useState(null);
  const [keys, setKeys] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [signingIn, setSigningIn] = useState(false);
  const [page, setPage] = useState('dashboard');
  const [now, setNow] = useState(() => Date.now());
  const pending = useRef(new Set());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const { token, loginError } = takeFromUrl();
    if (token) { writeStored(token); setSession(token); }
    if (loginError) setNotice({ kind: 'bad', text: 'Discord sign-in failed. Please try again.' });
  }, []);

  const dropSession = useCallback((text) => {
    writeStored('');
    setSession('');
    setUser(null);
    setKeys(null);
    if (text) setNotice({ kind: 'bad', text });
  }, []);

  const call = useCallback(async (path, options = {}) => {
    const res = await fetch(`${API}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        'x-client-id': getClientId(),
        'x-account-session': session,
        ...(options.headers || {}),
      },
    });
    if (res.status === 401) {
      dropSession('Your sign-in has expired. Please sign in again.');
      const e = new Error('expired');
      e.expired = true;
      throw e;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return data;
  }, [session, dropSession]);

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true);
    try {
      const d = await call('/premium/account/keys');
      setUser(d.user || null);
      setKeys(Array.isArray(d.keys) ? d.keys : []);
    } catch (e) {
      if (!e.expired && !quiet) setNotice({ kind: 'bad', text: 'Could not load your data. Please try again.' });
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [call]);

  useEffect(() => { if (session) load(false); }, [session, load]);

  // Segarkan otomatis tiap 30 dtk supaya statistik tetap baru (hanya saat tab terlihat)
  useEffect(() => {
    if (!session) return undefined;
    const t = setInterval(() => { if (!document.hidden) load(true); }, 30000);
    return () => clearInterval(t);
  }, [session, load]);

  const signIn = async () => {
    setSigningIn(true);
    setNotice(null);
    try {
      const res = await fetch(`${API}/premium/account/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-client-id': getClientId() },
        body: '{}',
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || typeof d.redirectUrl !== 'string' || !d.redirectUrl.startsWith('https://discord.com/')) {
        throw new Error('start');
      }
      window.location.assign(d.redirectUrl);
    } catch {
      setNotice({ kind: 'bad', text: 'Could not start Discord sign-in. Please try again.' });
      setSigningIn(false);
    }
  };

  const toggle = async (keyId, featId, next) => {
    const lock = `${keyId}:${featId}`;
    if (pending.current.has(lock)) return;
    pending.current.add(lock);
    const patch = (value) => setKeys((list) => (list
      ? list.map((k) => (k.id !== keyId ? k : {
        ...k, features: k.features.map((f) => (f.id !== featId ? f : { ...f, on: value })),
      }))
      : list));
    patch(next);
    try {
      await call('/premium/account/toggle', {
        method: 'POST',
        body: JSON.stringify({ keyId, id: featId, enabled: next }),
      });
    } catch (e) {
      if (!e.expired) {
        patch(!next);
        setNotice({ kind: 'bad', text: 'Could not save that change. Please try again.' });
      }
    } finally {
      pending.current.delete(lock);
    }
  };

  const displayName = user ? (user.name || user.username || 'Discord user') : '';
  const accounts = keys ? keys.flatMap((k) => (k.accounts || []).map((a) => ({ ...a, key: k.key }))) : [];
  const online = accounts.filter((a) => isOnline(a, now));
  const withStats = online.filter((a) => a.stats);
  const sum = (f) => withStats.reduce((n, a) => n + f(a.stats), 0);
  const slimeAvg = perHour(sum((s) => s.slimeKills), sum((s) => s.slimeSec));
  const skelAvg = perHour(sum((s) => s.skelKills), sum((s) => s.skelSec));
  const lefts = withStats.map((a) => bossLeftNow(a, now)).filter((v) => v !== null);
  const bossLeft = lefts.length ? Math.min(...lefts) : null;
  const hasData = keys && keys.length > 0;

  return (
    <div className="ft">
      <style>{CSS}</style>
      <div className="ft-wrap">
        {notice && <div className={`ft-notice ${notice.kind}`} role="alert">{notice.text}</div>}

        {!session && (
          <section className="ft-card ft-center">
            <h2>Sign in to open your dashboard</h2>
            <p>Use the Discord account linked to your Premium key.</p>
            <button type="button" className="ft-btn ft-primary" onClick={signIn} disabled={signingIn}>
              {signingIn ? 'Redirecting…' : 'Sign in with Discord'}
            </button>
          </section>
        )}

        {session && keys === null && (
          <section className="ft-card ft-center" aria-live="polite">
            {loading ? <p>Loading your dashboard…</p> : (
              <button type="button" className="ft-btn ft-primary" onClick={() => load(false)}>Try again</button>
            )}
          </section>
        )}

        {session && keys && keys.length === 0 && (
          <section className="ft-card ft-center">
            <h2>No Premium keys found</h2>
            <p>
              No active Premium key is linked to this Discord account yet. Ask an admin to link your key
              to your Discord account, then refresh this page.
            </p>
            <button type="button" className="ft-btn" onClick={() => load(false)} disabled={loading}>Refresh</button>
            <div style={{ marginTop: 12 }}>
              <button type="button" className="ft-btn" onClick={() => dropSession('')}>Sign out</button>
            </div>
          </section>
        )}

        {session && hasData && (
          <div className="ft-shell">
            <aside className="ft-side">
              <div className="ft-who">
                {user && user.avatar
                  ? <img className="ft-avatar" src={user.avatar} alt="" width="44" height="44" referrerPolicy="no-referrer" />
                  : <div className="ft-avatar ft-avatar-fb" aria-hidden="true">{displayName.slice(0, 1).toUpperCase()}</div>}
                <div className="ft-whotext">
                  <b>{displayName}</b>
                  <span>{user && user.username ? `@${user.username}` : 'Premium'}</span>
                </div>
              </div>
              <nav className="ft-nav" aria-label="Dashboard">
                {PAGES.map(([id, label]) => (
                  <button
                    key={id} type="button" className="ft-navbtn"
                    aria-current={page === id ? 'page' : undefined} onClick={() => setPage(id)}
                  >{label}</button>
                ))}
              </nav>
              <div className="ft-sidefoot">
                <button type="button" className="ft-btn" onClick={() => load(false)} disabled={loading}>
                  {loading ? 'Refreshing…' : 'Refresh'}
                </button>
                <button type="button" className="ft-btn" onClick={() => dropSession('')}>Sign out</button>
              </div>
            </aside>

            <main className="ft-main">
              {page === 'dashboard' && (
                <>
                  <h1 className="ft-title">Dashboard</h1>
                  <div className="ft-stats">
                    <div className="ft-stat">
                      <span>Avg Slime</span>
                      <b>{slimeAvg}</b>
                      <em>kills / hour</em>
                    </div>
                    <div className="ft-stat">
                      <span>Avg Skeleton</span>
                      <b>{skelAvg}</b>
                      <em>kills / hour</em>
                    </div>
                    <div className="ft-stat">
                      <span>Boss spawn</span>
                      <b>{bossLeft === null ? '—' : bossLeft === 0 ? 'Now' : clock(bossLeft)}</b>
                      <em>{bossLeft === null ? 'no data yet' : 'until next boss'}</em>
                    </div>
                    <div className="ft-stat">
                      <span>Accounts online</span>
                      <b>{online.length}</b>
                      <em>of {accounts.length}</em>
                    </div>
                  </div>
                  <p className="ft-muted">
                    Averages are across your online accounts, counted only while Auto Slime / Auto Skeleton is on,
                    and need at least 1 minute of farming. Numbers restart when a script restarts.
                  </p>
                  {online.length === 0 && (
                    <p className="ft-muted">No account is online. Run the script and the stats appear within a minute.</p>
                  )}
                </>
              )}

              {page === 'features' && (
                <>
                  <h1 className="ft-title">Features</h1>
                  <p className="ft-muted ft-intro">Running scripts pick up changes within about a minute.</p>
                  {keys.map((k) => (
                    <section className="ft-card" key={k.id}>
                      <div className="ft-keyrow">
                        <code className="ft-key">{k.key}</code>
                        <div className="ft-meta"><span>{timeLeft(k)}</span></div>
                      </div>
                      {k.features.length === 0 ? (
                        <p className="ft-muted">No features are available to control yet.</p>
                      ) : (
                        <ul className="ft-list">
                          {k.features.map((f) => {
                            const lid = `lbl-${k.id}-${f.id}`;
                            return (
                              <li key={f.id}>
                                <div>
                                  <span id={lid} className="ft-name">{f.label}</span>
                                  <span className="ft-game">{f.game === 'all' ? 'All games' : f.game}</span>
                                </div>
                                <button
                                  type="button" role="switch" aria-checked={f.on} aria-labelledby={lid}
                                  className="ft-switch" onClick={() => toggle(k.id, f.id, !f.on)}
                                />
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  ))}
                </>
              )}

              {page === 'accounts' && (
                <>
                  <h1 className="ft-title">Accounts</h1>
                  <p className="ft-muted ft-intro">Roblox accounts that ran your script. Updated about every minute.</p>
                  {accounts.length === 0 ? (
                    <section className="ft-card">
                      <p className="ft-muted" style={{ margin: 0 }}>No accounts yet. They appear after you run the script with one of your keys.</p>
                    </section>
                  ) : (
                    <div className="ft-grid">
                      {accounts.map((a) => {
                        const on = isOnline(a, now);
                        const s = a.stats;
                        const left = bossLeftNow(a, now);
                        return (
                          <article className="ft-card ft-acc" key={`${a.key}:${a.name}`}>
                            <div className="ft-acchead">
                              <b>{a.name}</b>
                              <span className={`ft-pill ${on ? 'on' : ''}`}>{on ? 'Online' : 'Offline'}</span>
                            </div>
                            <code className="ft-key ft-key-sm">{a.key}</code>
                            {!s ? (
                              <p className="ft-muted">Waiting for the first stats update.</p>
                            ) : (
                              <dl className="ft-rows">
                                <div>
                                  <dt>Auto Slime {s.slimeOn && <i className="ft-dot" title="On" />}</dt>
                                  <dd>{perHour(s.slimeKills, s.slimeSec)}/h <small>· {s.slimeKills} kills</small></dd>
                                </div>
                                <div>
                                  <dt>Auto Skeleton {s.skelOn && <i className="ft-dot" title="On" />}</dt>
                                  <dd>{perHour(s.skelKills, s.skelSec)}/h <small>· {s.skelKills} kills</small></dd>
                                </div>
                                <div>
                                  <dt>Auto Boss {s.bossOn && <i className="ft-dot" title="On" />}</dt>
                                  <dd>{s.bossKills} kills <small>· next {left === null ? '—' : left === 0 ? 'now' : clock(left)}</small></dd>
                                </div>
                              </dl>
                            )}
                            <p className="ft-game">Last seen {ago(a.lastSeen, now)}</p>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </main>
          </div>
        )}
      </div>
    </div>
  );
}

const CSS = `
.ft{min-height:100vh;background:radial-gradient(900px 500px at 80% -10%,rgba(74,222,128,.12),transparent 60%),#0a0e0b;color:#e8f3ea;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
.ft *{box-sizing:border-box}
.ft-wrap{max-width:1040px;margin:0 auto;padding:28px 18px 64px}
.ft-shell{display:grid;grid-template-columns:230px 1fr;gap:20px;align-items:start}
.ft-side{position:sticky;top:16px;background:#111812;border:1px solid #22301f;border-radius:14px;padding:16px;display:flex;flex-direction:column;gap:16px}
.ft-who{display:flex;align-items:center;gap:12px;min-width:0}
.ft-whotext{min-width:0}
.ft-whotext b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ft-whotext span{display:block;font-size:12.5px;color:#9fb3a4;overflow:hidden;text-overflow:ellipsis}
.ft-avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid #2c3f2d;flex:none}
.ft-avatar-fb{display:grid;place-items:center;background:#16201a;color:#84ff5a;font-weight:700;font-size:18px}
.ft-nav{display:flex;flex-direction:column;gap:4px}
.ft-navbtn{height:40px;padding:0 12px;border:0;border-radius:9px;background:transparent;color:#9fb3a4;font:inherit;font-weight:600;text-align:left;cursor:pointer;border-left:3px solid transparent}
.ft-navbtn:hover{background:#16201a;color:#e8f3ea}
.ft-navbtn[aria-current="page"]{background:#16201a;color:#84ff5a;border-left-color:#4ade80}
.ft-navbtn:focus-visible,.ft-btn:focus-visible{outline:2px solid #84ff5a;outline-offset:2px}
.ft-sidefoot{display:flex;flex-direction:column;gap:8px;border-top:1px solid #1d2a1e;padding-top:14px}
.ft-main{min-width:0}
.ft-title{margin:0 0 14px;font-size:24px}
.ft-card{background:#111812;border:1px solid #22301f;border-radius:14px;padding:20px;margin-bottom:14px}
.ft-center{text-align:center;padding:36px 20px;max-width:560px;margin:40px auto}
.ft-center h2{margin:0 0 8px;font-size:20px}
.ft-center p{margin:0 0 18px;color:#9fb3a4}
.ft-btn{height:40px;padding:0 16px;border-radius:9px;border:1px solid #2c3f2d;background:#16201a;color:#e8f3ea;font:inherit;font-weight:600;cursor:pointer}
.ft-btn:hover{background:#1c2a20}
.ft-btn:disabled{opacity:.55;cursor:not-allowed}
.ft-primary{background:#4ade80;border-color:#4ade80;color:#06220f}
.ft-primary:hover{background:#84ff5a}
.ft-notice{border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:14px}
.ft-notice.bad{background:#2a1214;border:1px solid #5a2a2e;color:#ffb4b8}
.ft-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:14px}
.ft-stat{background:#111812;border:1px solid #22301f;border-radius:12px;padding:16px}
.ft-stat span{display:block;font-size:12.5px;color:#9fb3a4}
.ft-stat b{display:block;font-size:28px;margin-top:4px;color:#84ff5a;font-variant-numeric:tabular-nums}
.ft-stat em{display:block;font-style:normal;font-size:12px;color:#7f9585;margin-top:2px}
.ft-intro{margin:0 0 12px}
.ft-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:14px}
.ft-acc{margin:0}
.ft-acchead{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:6px}
.ft-pill{font-size:12px;font-weight:700;padding:3px 10px;border-radius:99px;background:#1d2a1e;color:#8a9a90}
.ft-pill.on{background:rgba(74,222,128,.18);color:#84ff5a}
.ft-keyrow{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.ft-key{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;word-break:break-all;color:#84ff5a}
.ft-key-sm{display:block;font-size:11.5px;color:#7f9585;margin-bottom:10px}
.ft-meta{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:#9fb3a4}
.ft-rows{margin:0 0 8px}
.ft-rows div{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid #1d2a1e;font-size:14px}
.ft-rows dt{color:#9fb3a4}
.ft-rows dd{margin:0;font-weight:600;font-variant-numeric:tabular-nums;text-align:right}
.ft-rows small{font-weight:400;color:#7f9585}
.ft-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#4ade80;margin-left:4px}
.ft-list{list-style:none;margin:12px 0 0;padding:0}
.ft-list li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border-top:1px solid #1d2a1e}
.ft-name{display:block;font-weight:600}
.ft-game{display:block;font-size:12.5px;color:#7f9585;margin-top:2px}
.ft-muted{color:#9fb3a4;margin:12px 0 0;font-size:14px}
.ft-switch{position:relative;width:46px;height:26px;flex:none;border-radius:99px;border:1px solid #2c3f2d;background:#16201a;padding:0;cursor:pointer;transition:background .15s,border-color .15s}
.ft-switch::after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#8a9a90;transition:transform .15s,background .15s}
.ft-switch[aria-checked="true"]{background:rgba(74,222,128,.25);border-color:#4ade80}
.ft-switch[aria-checked="true"]::after{transform:translateX(20px);background:#84ff5a}
.ft-switch:focus-visible{outline:2px solid #84ff5a;outline-offset:3px}
@media (max-width:860px){
  .ft-shell{grid-template-columns:1fr}
  .ft-side{position:static}
  .ft-nav{flex-direction:row;overflow-x:auto}
  .ft-navbtn{border-left:0;border-bottom:3px solid transparent;flex:none}
  .ft-navbtn[aria-current="page"]{border-bottom-color:#4ade80}
  .ft-sidefoot{flex-direction:row}
  .ft-stats{grid-template-columns:repeat(2,1fr)}
  .ft-grid{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){.ft *{transition:none !important;animation:none !important}}
`;