import { useState, useEffect, useCallback, useRef } from 'react';
import { getClientId } from '../utils/clientId';
import { API } from '../utils/api';

const SESSION_KEY = 'bokhubAccountSession';

const readStored = () => {
  try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
};
const writeStored = (v) => {
  try {
    if (v) sessionStorage.setItem(SESSION_KEY, v); else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable */ }
};

// Ambil #s=<token> dan ?login=error dari URL, lalu bersihkan alamatnya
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

export default function Features() {
  const [session, setSession] = useState(readStored);
  const [user, setUser] = useState(null);
  const [keys, setKeys] = useState(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const [signingIn, setSigningIn] = useState(false);
  const pending = useRef(new Set());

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

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await call('/premium/account/keys');
      setUser(d.user || null);
      setKeys(Array.isArray(d.keys) ? d.keys : []);
    } catch (e) {
      if (!e.expired) setNotice({ kind: 'bad', text: 'Could not load your keys. Please try again.' });
    } finally {
      setLoading(false);
    }
  }, [call]);

  useEffect(() => { if (session) load(); }, [session, load]);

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

  // Optimistis: ubah dulu, kembalikan kalau gagal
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

  return (
    <div className="ft">
      <style>{CSS}</style>
      <div className="ft-wrap">
        <header className="ft-head">
          <div>
            <h1>Features</h1>
            <p>Turn Premium features on or off for each of your keys. Running scripts pick up changes within about a minute.</p>
          </div>
          {session && (
            <div className="ft-user">
              {user && user.username && <span>Signed in as <b>{user.username}</b></span>}
              <button type="button" className="ft-btn" onClick={() => dropSession('')}>Sign out</button>
            </div>
          )}
        </header>

        {notice && <div className={`ft-notice ${notice.kind}`} role="alert">{notice.text}</div>}

        {!session && (
          <section className="ft-card ft-center">
            <h2>Sign in to manage your features</h2>
            <p>Use the Discord account linked to your Premium key.</p>
            <button type="button" className="ft-btn ft-primary" onClick={signIn} disabled={signingIn}>
              {signingIn ? 'Redirecting…' : 'Sign in with Discord'}
            </button>
          </section>
        )}

        {session && keys === null && (
          <section className="ft-card ft-center" aria-live="polite">
            {loading ? <p>Loading your keys…</p> : (
              <button type="button" className="ft-btn ft-primary" onClick={load}>Try again</button>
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
            <button type="button" className="ft-btn" onClick={load} disabled={loading}>Refresh</button>
          </section>
        )}

        {session && keys && keys.map((k) => (
          <section className="ft-card" key={k.id}>
            <div className="ft-keyrow">
              <code className="ft-key">{k.key}</code>
              <div className="ft-meta">
                <span>{timeLeft(k)}</span>
                <span>{k.devices}/{k.maxDevices === 0 ? '∞' : k.maxDevices} devices</span>
              </div>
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
      </div>
    </div>
  );
}

const CSS = `
.ft{min-height:100vh;background:radial-gradient(900px 500px at 80% -10%,rgba(74,222,128,.12),transparent 60%),#0a0e0b;color:#e8f3ea;font-family:system-ui,-apple-system,'Segoe UI',sans-serif}
.ft *{box-sizing:border-box}
.ft-wrap{max-width:760px;margin:0 auto;padding:32px 18px 64px}
.ft-head{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:20px}
.ft-head h1{margin:0;font-size:28px}
.ft-head p{margin:6px 0 0;color:#9fb3a4;max-width:480px}
.ft-user{display:flex;align-items:center;gap:12px;color:#9fb3a4;font-size:14px}
.ft-card{background:#111812;border:1px solid #22301f;border-radius:14px;padding:20px;margin-bottom:14px}
.ft-center{text-align:center;padding:36px 20px}
.ft-center h2{margin:0 0 8px;font-size:20px}
.ft-center p{margin:0 0 18px;color:#9fb3a4}
.ft-btn{height:40px;padding:0 16px;border-radius:9px;border:1px solid #2c3f2d;background:#16201a;color:#e8f3ea;font:inherit;font-weight:600;cursor:pointer}
.ft-btn:hover{background:#1c2a20}
.ft-btn:disabled{opacity:.55;cursor:not-allowed}
.ft-primary{background:#4ade80;border-color:#4ade80;color:#06220f}
.ft-primary:hover{background:#84ff5a}
.ft-btn:focus-visible{outline:2px solid #84ff5a;outline-offset:2px}
.ft-notice{border-radius:10px;padding:12px 14px;margin-bottom:14px;font-size:14px}
.ft-notice.bad{background:#2a1214;border:1px solid #5a2a2e;color:#ffb4b8}
.ft-keyrow{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.ft-key{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;word-break:break-all;color:#84ff5a}
.ft-meta{display:flex;gap:14px;font-size:13px;color:#9fb3a4}
.ft-list{list-style:none;margin:0;padding:0}
.ft-list li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border-top:1px solid #1d2a1e}
.ft-name{display:block;font-weight:600}
.ft-game{display:block;font-size:12.5px;color:#7f9585;margin-top:2px}
.ft-muted{color:#9fb3a4;margin:0}
.ft-switch{position:relative;width:46px;height:26px;flex:none;border-radius:99px;border:1px solid #2c3f2d;background:#16201a;padding:0;cursor:pointer;transition:background .15s,border-color .15s}
.ft-switch::after{content:'';position:absolute;top:2px;left:2px;width:20px;height:20px;border-radius:50%;background:#8a9a90;transition:transform .15s,background .15s}
.ft-switch[aria-checked="true"]{background:rgba(74,222,128,.25);border-color:#4ade80}
.ft-switch[aria-checked="true"]::after{transform:translateX(20px);background:#84ff5a}
.ft-switch:focus-visible{outline:2px solid #84ff5a;outline-offset:3px}
@media (prefers-reduced-motion:reduce){.ft *{transition:none !important;animation:none !important}}
`;