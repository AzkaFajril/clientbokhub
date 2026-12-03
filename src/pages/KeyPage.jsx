import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { API } from '../utils/api';
import {
  store, apiHeaders as headers, formatDate, useTheme, cardStyle, gradient,
  PageShell, PageHeader, PrimaryBtn, GhostBtn, Toast, ErrorBox, Modal, ProgressRing,
  CheckIcon, TrashIcon, KeyIcon, LayersIcon, CodeIcon, ShieldIcon, DiscordIcon, ProviderIcon,
} from '../utils/ui';

const MAX_KEYS = 3;
const LOADER = `loadstring(game:HttpGet("https://raw.githubusercontent.com/AzkaFajril/123123213/refs/heads/main/rbx.lua"))()`;
const DISCORD_URL = 'https://discord.gg/8qh4UsmVkx';
// Server may try two providers one after another, so allow enough time
const REDIRECT_TIMEOUT_MS = 25000;

/* Provider ids used by the server are 'lootlabs' / 'workink'; the UI shows these names. */
const PROVIDER_NAMES = { lootlabs: 'LootLabs', workink: 'Work.ink' };
const providerName = (id) => PROVIDER_NAMES[id] || PROVIDER_NAMES.lootlabs;
const providerId = (name) => String(name || '').toLowerCase().replace(/[^a-z]/g, '');

/* Used only until /keys/config answers (or if it fails). The server is the source of truth
   and the admin panel edits these values: checkpoints = provider checkpoints WITHOUT Discord,
   total = checkpoints + Discord step. */
const DEFAULT_CONFIG = {
  defaultProvider: 'lootlabs',
  providers: [
    { id: 'lootlabs', name: 'LootLabs', enabled: true },
    { id: 'workink', name: 'Work.ink', enabled: true },
  ],
  plans: {
    lootlabs: {
      6: { enabled: true, checkpoints: 1, discord: false, total: 1 },
      12: { enabled: true, checkpoints: 2, discord: false, total: 2 },
      24: { enabled: true, checkpoints: 2, discord: true, total: 3 },
      48: { enabled: true, checkpoints: 4, discord: true, total: 5 },
    },
    workink: {
      6: { enabled: true, checkpoints: 1, discord: false, total: 1 },
      12: { enabled: true, checkpoints: 1, discord: false, total: 1 },
      24: { enabled: true, checkpoints: 2, discord: false, total: 2 },
      48: { enabled: true, checkpoints: 4, discord: false, total: 4 },
    },
  },
};

/* Enabled durations (sorted) for one provider */
const durationsFor = (config, name) => {
  const plans = config.plans?.[providerId(name)] || {};
  return Object.keys(plans)
    .filter((h) => plans[h].enabled !== false)
    .map(Number)
    .sort((a, b) => a - b);
};

/* Work.ink returns to us without a key id; the token may be kept under this id for retry. */
const WORKINK_FALLBACK_ID = '__workink';

/* Checkpoint tokens from the return URL are kept briefly so a claim can be retried
   after a temporary failure (for example "too fast" or a dropped connection). */
const FALLBACK_STORE_KEY = 'bokhub_claim_tokens';
const loadFallbackTokens = () => {
  try {
    const parsed = JSON.parse(store.get(FALLBACK_STORE_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};
const saveFallbackTokens = (obj) => store.set(FALLBACK_STORE_KEY, JSON.stringify(obj));

/* Only these errors may be retried with the same token: "too fast" and a Work.ink
   outage. In both cases the token was not consumed. The server sends these messages
   in Indonesian ("terlalu cepat", "Gagal menghubungi Work.ink"), so the patterns stay as is. */
const isRetryableError = (msg = '') => /terlalu cepat|gagal menghubungi work\.ink/i.test(msg);

/* Claim one checkpoint. LootLabs: token for a known key. Work.ink: the server finds the key. */
const postClaim = (id, token, isWorkink) =>
  isWorkink
    ? fetch(`${API}/keys/workink/claim`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token, keyId: id && id !== WORKINK_FALLBACK_ID ? id : undefined }),
      })
    : fetch(`${API}/keys/${encodeURIComponent(id)}/checkpoint`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ token }),
      });

const HIDDEN_TEXT = 'Your key will be created after all checkpoints are completed';
const getItemId = (k) => k?.keyId || k?.key || '';

const TABS = [
  { id: 'get', label: 'Get key', Icon: KeyIcon },
  { id: 'mine', label: 'My keys', Icon: LayersIcon },
  { id: 'check', label: 'Check key', Icon: ShieldIcon },
  { id: 'script', label: 'Script', Icon: CodeIcon },
];

/* ---------- reusable pieces ---------- */
function TabBar({ t, tab, setTab, count }) {
  return (
    <div className="flex justify-center mb-10">
      <div className="inline-flex items-center gap-1 p-1 rounded-full max-w-full overflow-x-auto" style={cardStyle(t)} role="tablist">
        {TABS.map(({ id, label, Icon }) => {
          const on = tab === id;
          return (
            <button
              key={id}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(id)}
              className="flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-full text-xs sm:text-sm whitespace-nowrap transition-all"
              style={on ? { background: gradient(t), color: '#000', fontWeight: 800 } : { color: t.muted }}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {id === 'mine' && count > 0 && (
                <span
                  className="text-[10px] px-1.5 rounded-full font-black"
                  style={on ? { background: '#00000030' } : { background: t.border, color: '#fff' }}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HelpNotice({ t }) {
  return (
    <div
      className="mb-6 rounded-2xl p-4 flex items-center gap-3"
      style={{ border: `1px solid ${t.border}`, background: '#00000030' }}
    >
      <DiscordIcon className="w-5 h-5 shrink-0" />
      <p className="flex-1 text-xs leading-relaxed" style={{ color: t.muted }}>
        Having trouble getting your key? Join our Discord and we will help you.
      </p>
      <a
        href={DISCORD_URL}
        target="_blank"
        rel="noreferrer"
        className="shrink-0 text-xs font-bold px-3.5 py-2 rounded-xl hover:bg-white/5 transition-colors"
        style={{ border: `1px solid ${t.accent}66`, color: t.accent }}
      >
        Join Discord
      </a>
    </div>
  );
}

function CheckpointPlan({ t, total, completed = 0, provider, allDone = false, discord = false }) {
  const checkpointCount = discord ? total - 1 : total;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-4">
        <h3 className="text-lg font-black">Checkpoint plan</h3>
        <span className="text-xs" style={{ color: t.muted }}>
          {discord
            ? `${checkpointCount} ${checkpointCount === 1 ? 'checkpoint' : 'checkpoints'} + Discord`
            : `${total} ${total === 1 ? 'checkpoint' : 'checkpoints'}`}
        </span>
      </div>
      <div>
        {Array.from({ length: total }).map((_, i) => {
          const done = allDone || i < completed;
          const next = !allDone && i === completed;
          const last = i === total - 1;
          const isDiscord = discord && i === 0;
          const n = discord ? i : i + 1; // LootLabs checkpoint number
          return (
            <div key={i} className="relative flex items-center gap-4 pb-4">
              {!last && (
                <span
                  className="absolute left-4 top-8 w-px"
                  style={{ bottom: -2, background: done ? t.accent : t.border, transform: 'translateX(-50%)' }}
                />
              )}
              <span
                className="relative z-10 flex items-center justify-center w-8 h-8 rounded-full shrink-0 text-xs font-black"
                style={
                  done
                    ? { background: gradient(t), color: '#000' }
                    : next
                    ? { border: `2px solid ${t.accent}`, color: t.accent, background: t.card }
                    : { border: `1px solid ${t.border}`, color: t.muted, background: t.card }
                }
              >
                {done ? <CheckIcon className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <div
                className="flex-1 flex items-center gap-3 rounded-xl px-3 py-2.5"
                style={{ background: next ? `${t.accent}10` : '#00000030', border: `1px solid ${next ? `${t.accent}55` : t.border}` }}
              >
                {isDiscord ? (
                  <DiscordIcon className="w-4 h-4" />
                ) : (
                  <ProviderIcon type={provider} className="w-4 h-4" />
                )}
                <span className="text-sm font-bold" style={{ color: done ? t.accent : next ? '#fff' : t.muted }}>
                  {isDiscord ? 'Join Discord' : `${provider} ${n}/${checkpointCount}`}
                </span>
                <span className="ml-auto text-[11px]" style={{ color: done ? t.accent : t.muted }}>
                  {done ? 'Completed' : next ? 'Next' : 'Locked'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ProviderPicker({ t, providers, provider, onChange }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {providers.map(({ name: p, enabled: available }) => {
        const on = provider === p;
        return (
          <button
            key={p}
            onClick={() => available && onChange(p)}
            disabled={!available}
            title={available ? '' : 'Coming soon'}
            className="flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-bold transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            style={{
              border: `1px solid ${on ? t.accent : t.border}`,
              background: on ? `${t.accent}12` : '#00000030',
              color: on ? '#fff' : t.muted,
            }}
          >
            <ProviderIcon type={p} />
            {p}
            {!available && <span className="text-[10px]" style={{ color: t.muted }}>Soon</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- page ---------- */
export default function KeyPage() {
  const t = useTheme();
  const box = cardStyle(t);

  const [tab, setTab] = useState('get');
  const [duration, setDuration] = useState(6);
  const [config, setConfig] = useState(DEFAULT_CONFIG);
  const [provider, setProvider] = useState(() => {
    const saved = store.get('bokhub_provider');
    return Object.values(PROVIDER_NAMES).includes(saved) ? saved : PROVIDER_NAMES.lootlabs;
  });
  const [keys, setKeys] = useState([]);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(false);
  const [redirectUrl, setRedirectUrl] = useState('');
  const [booting, setBooting] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [copied, setCopied] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [fallbackTokens, setFallbackTokens] = useState(loadFallbackTokens);

  const [checkInput, setCheckInput] = useState('');
  const [checkResult, setCheckResult] = useState(null);
  const [checking, setChecking] = useState(false);

  const [searchParams, setSearchParams] = useSearchParams();
  const ran = useRef(false);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  // Pick a provider and make sure the chosen duration exists for it
  const applyProvider = (p, cfg = config) => {
    setProvider(p);
    store.set('bokhub_provider', p);
    const list = durationsFor(cfg, p);
    setDuration((d) => (list.includes(d) ? d : list[0] ?? d));
  };
  const changeProvider = (p) => applyProvider(p);

  // Load provider/plan settings (edited from the admin panel). Falls back to defaults on failure.
  const loadConfig = async () => {
    try {
      const res = await fetch(`${API}/keys/config`, { headers });
      if (!res.ok) return;
      const data = await res.json();
      if (!data || !Array.isArray(data.providers) || !data.plans) return;
      setConfig(data);

      const saved = store.get('bokhub_provider');
      const enabled = data.providers.filter((p) => p.enabled);
      const savedOk = enabled.some((p) => p.name === saved);
      const fallback = enabled.find((p) => p.id === data.defaultProvider) || enabled[0];
      applyProvider(savedOk ? saved : fallback ? fallback.name : saved, data);
    } catch {
      /* keep defaults */
    }
  };

  const switchTab = (next) => {
    setTab(next);
    setError('');
  };

  const setFallbackToken = (id, token) => {
    setFallbackTokens((cur) => {
      const next = { ...cur };
      if (token) next[id] = token;
      else delete next[id];
      saveFallbackTokens(next);
      return next;
    });
  };

  const loadKeys = async (preferredId) => {
    const res = await fetch(`${API}/keys/mine`, { headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Failed to load keys');

    const sorted = [...(data.keys || [])].sort((a, b) => {
      if (a.status === 'ready' && b.status !== 'ready') return 1;
      if (a.status !== 'ready' && b.status === 'ready') return -1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    setKeys(sorted);
    setSelected((cur) => {
      const want = preferredId || cur;
      if (want && sorted.some((k) => getItemId(k) === want)) return want;
      const pending = sorted.find((k) => k.status !== 'ready');
      return getItemId(pending || sorted[0]) || null;
    });
    return sorted;
  };

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const init = async () => {
      const fromCheckpoint = searchParams.get('checkpoint_success') === 'true';
      const targetId = searchParams.get('keyId');
      const token = searchParams.get('token');
      const discordResult = searchParams.get('discord'); // ok | notjoined | error
      // Work.ink sends the user back with ?provider=workink&token=... and NO keyId
      const isWorkinkReturn = searchParams.get('provider') === 'workink' && !!token;

      // Clear the URL right away. The token is saved to localStorage first,
      // so a temporary failure does not lose it.
      if (fromCheckpoint || targetId || token || discordResult || isWorkinkReturn) setSearchParams({}, { replace: true });

      try {
        await loadConfig();
        if (discordResult) {
          // Returned from Discord verification
          setTab('mine');
          if (discordResult === 'ok') {
            showToast('Discord verified ✓ Now continue with the checkpoints.');
          } else if (discordResult === 'notjoined') {
            setError('We could not find you in our Discord server. Join the server first, then press "Verify Discord" again.');
          } else {
            setError('Discord verification failed. Please try again.');
          }
          await loadKeys(targetId || undefined);
        } else if ((fromCheckpoint && targetId && token) || isWorkinkReturn) {
          setTab('mine');
          // Work.ink has no keyId in the URL: use the key we were working on before leaving
          const claimId = targetId || (isWorkinkReturn ? store.get('bokhub_pending_key_id') : '') || '';
          const storeId = claimId || WORKINK_FALLBACK_ID;
          setFallbackToken(storeId, token);

          let res = null;
          let data = {};
          try {
            res = await postClaim(claimId, token, isWorkinkReturn);
            data = await res.json().catch(() => ({}));
          } catch {
            setError('Connection problem. Press "Claim checkpoint" to try again.');
          }

          if (res && res.ok) {
            setFallbackToken(storeId, null);
            showToast(
              data.status === 'ready'
                ? 'All checkpoints completed! Your key is ready.'
                : `Checkpoint ${data.checkpointsCompleted} completed ✓`
            );
          } else if (res) {
            const msg = data.error || 'Checkpoint failed';
            setError(msg);
            if (!isRetryableError(msg)) setFallbackToken(storeId, null);
          }

          await loadKeys((res && res.ok && data.keyId) || claimId || undefined);
        } else {
          const list = await loadKeys();
          if (list.length > 0) setTab('mine');
        }
      } catch (e) {
        setError(e.message);
      } finally {
        setBooting(false);
      }
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onShow = (e) => { if (e.persisted) setLoading(false); };
    window.addEventListener('pageshow', onShow);
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  const generateKey = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/keys/generate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ durationHours: Number(duration), provider }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Failed to start checkpoints (${res.status})`);
      store.set('bokhub_provider', provider);
      const createdId = getItemId(data);
      await loadKeys(createdId);
      setTab('mine');
      showToast('Checkpoints started. Finish them to get your key.');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/keys/${encodeURIComponent(deleteTarget)}`, { method: 'DELETE', headers });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to delete');
      }
      setFallbackToken(deleteTarget, null);
      showToast('Deleted successfully');
      setDeleteTarget(null);
      await loadKeys();
    } catch (err) {
      setError(err.message);
      setDeleteTarget(null);
    } finally {
      setLoading(false);
    }
  };

  const goToProvider = async (keyItem) => {
    const targetId = getItemId(keyItem);
    if (!targetId) return;

    setLoading(true);
    setError('');
    setRedirectUrl('');
    store.set('bokhub_pending_key_id', targetId);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REDIRECT_TIMEOUT_MS);
    try {
      const res = await fetch(`${API}/keys/${encodeURIComponent(targetId)}/redirect`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ provider: providerName(keyItem.provider) }),
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      clearTimeout(timeoutId);
      if (!res.ok || !data.redirectUrl) {
        throw new Error(data.error || `Failed to get checkpoint link (${res.status})`);
      }

      // New checkpoint session: drop the old token
      setFallbackToken(targetId, null);
      setFallbackToken(WORKINK_FALLBACK_ID, null);

      setRedirectUrl(data.redirectUrl);
      window.location.assign(data.redirectUrl);
      setTimeout(() => setLoading(false), 4000);
    } catch (e) {
      clearTimeout(timeoutId);
      if (e.name === 'AbortError') setError('Connection timed out. Please try again.');
      else setError(e.message);
      setLoading(false);
    }
  };

  // Discord step: ask the server for the Discord OAuth URL, then go there
  const joinDiscord = async (keyItem) => {
    const targetId = getItemId(keyItem);
    if (!targetId) return;

    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API}/keys/${encodeURIComponent(targetId)}/discord/start`, {
        method: 'POST',
        headers,
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirectUrl) {
        throw new Error(data.error || `Failed to start Discord verification (${res.status})`);
      }
      window.location.assign(data.redirectUrl);
      setTimeout(() => setLoading(false), 4000);
    } catch (e) {
      setError(e.message);
      setLoading(false);
    }
  };

  // Manual claim: available when a saved token exists for this key
  const claimCheckpoint = async (keyItem) => {
    const targetId = getItemId(keyItem);
    if (!targetId) return;
    const isWorkink = keyItem.provider === 'workink';
    // Work.ink may have saved the token without a key id
    const storeId = fallbackTokens[targetId] ? targetId : isWorkink && fallbackTokens[WORKINK_FALLBACK_ID] ? WORKINK_FALLBACK_ID : targetId;
    const token = fallbackTokens[storeId];
    if (!token) return;

    setLoading(true);
    setError('');
    try {
      const res = await postClaim(targetId, token, isWorkink);
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg = data.error || 'Checkpoint failed';
        if (!isRetryableError(msg)) setFallbackToken(storeId, null);
        throw new Error(msg);
      }

      setFallbackToken(storeId, null);
      showToast(
        data.status === 'ready'
          ? 'All checkpoints completed! Your key is ready.'
          : `Checkpoint ${data.checkpointsCompleted} completed ✓`
      );
      await loadKeys(targetId);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const checkKey = async () => {
    const value = checkInput.trim();
    if (!value) return;
    setChecking(true);
    setCheckResult(null);
    try {
      let info = null;
      try {
        const res = await fetch(`${API}/keys/${encodeURIComponent(value)}/status`, { headers });
        if (res.ok) info = await res.json();
      } catch (err) {
        console.warn('Failed to check with server', err);
      }

      const mine = keys.find((k) => k.key === value);
      if (!info && mine) info = mine;

      if (!info) {
        setCheckResult({ found: false });
      } else {
        const expired = info.expiresAt && new Date(info.expiresAt) < new Date();
        const isReady = info.status === 'ready' || info.checkpointsCompleted >= info.checkpointsRequired;

        setCheckResult({
          found: true,
          key: info.key || (isReady ? value : null),
          status: expired ? 'expired' : isReady ? 'ready' : 'pending',
          durationHours: info.durationHours,
          expiresAt: info.expiresAt,
          done: info.checkpointsCompleted || 0,
          total: info.checkpointsRequired || 1,
          devices: info.deviceCount ?? (info.hwidLocked ? 1 : 0),
          maxDevices: info.maxDevices ?? 1,
        });
      }
    } catch (e) {
      console.error(e);
      setCheckResult({ found: false });
    } finally {
      setChecking(false);
    }
  };

  const copy = (text, id) => {
    if (!text) return;
    try { navigator.clipboard.writeText(text); } catch { /* ignore */ }
    setCopied(id);
    setTimeout(() => setCopied(''), 1800);
  };

  const isReadyKey = (k) => k.status === 'ready' && !!k.key;
  const progressOf = (k) => ({
    done: k.checkpointsCompleted || 0,
    total: k.checkpointsRequired || 2,
  });

  const current = keys.find((k) => getItemId(k) === selected) || null;
  const ready = current ? isReadyKey(current) : false;
  const providersDone = current ? current.checkpointsCompleted >= current.checkpointsRequired : false;
  const currentProgress = current ? progressOf(current) : { done: 0, total: 2 };
  const percent = Math.round((currentProgress.done / currentProgress.total) * 100);
  const canCreate = keys.length < MAX_KEYS;
  const providerList = config.providers;
  const planList = durationsFor(config, provider);
  const plans = config.plans?.[providerId(provider)] || {};
  const previewPlan = plans[duration] || plans[planList[0]] || { checkpoints: 1, discord: false, total: 1 };
  const previewTotal = previewPlan.total;
  const previewDiscord = !!previewPlan.discord;
  const anyDiscordPlan = planList.some((h) => plans[h]?.discord);
  // The provider and Discord step are fixed per key by the server when the key is created
  const currentDiscord = current ? !!current.discordRequired : false;
  const currentProvider = current ? providerName(current.provider) : provider;
  const needsDiscordStep = current ? current.nextStep === 'discord' : false;
  const deviceText = (n, max) => `${n}/${max === 0 ? '∞' : max} devices`;
  const canManualClaim = current
    ? !!fallbackTokens[getItemId(current)] || (current.provider === 'workink' && !!fallbackTokens[WORKINK_FALLBACK_ID])
    : false;

  const statusTone = (s) =>
    s === 'expired'
      ? { c: '#f87171', bg: '#ef444414', bd: '#ef444455' }
      : s === 'ready'
      ? { c: t.accent, bg: `${t.accent}12`, bd: `${t.accent}55` }
      : { c: '#fcd34d', bg: '#fcd34d12', bd: '#fcd34d55' };

  return (
    <PageShell t={t} width="max-w-xl">
      {toast && <Toast t={t}>{toast}</Toast>}

      {deleteTarget && (
        <Modal
          t={t}
          title="Delete key?"
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <GhostBtn t={t} onClick={() => setDeleteTarget(null)}>Cancel</GhostBtn>
              <GhostBtn t={t} danger onClick={confirmDelete} disabled={loading}>{loading ? 'Deleting…' : 'Yes, delete'}</GhostBtn>
            </>
          }
        >
          This key or checkpoint progress will be permanently deleted and your quota will be restored.
        </Modal>
      )}

      <TabBar t={t} tab={tab} setTab={switchTab} count={keys.length} />

      {error && <ErrorBox onClose={() => setError('')}>{error}</ErrorBox>}

      {(tab === 'get' || tab === 'mine') && !booting && <HelpNotice t={t} />}

      {booting ? (
        <div className="py-24 text-center text-sm animate-pulse" style={{ color: t.muted }}>Loading…</div>
      ) : (
        <div key={tab} className="bh-in">
          {/* GET KEY */}
          {tab === 'get' && (
            <div>
              <PageHeader
                t={t}
                eyebrow="Free key"
                title="Get your free key"
                subtitle="Choose a duration, then complete the checkpoints to get your BOKHUB key."
              />

              <label className="block text-sm font-black mb-3">Key duration</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
                {planList.map((d) => {
                  const cp = plans[d].checkpoints;
                  const on = duration === d;
                  const withDiscord = !!plans[d].discord;
                  return (
                    <button
                      key={d}
                      onClick={() => setDuration(d)}
                      aria-pressed={on}
                      className="bh-lift flex flex-col items-center py-4 rounded-2xl"
                      style={{ border: `1px solid ${on ? t.accent : t.border}`, background: on ? `${t.accent}12` : t.card, boxShadow: on ? `0 0 30px ${t.accent}1f` : 'none' }}
                    >
                      <span className="text-xl font-black" style={{ color: on ? t.accent : '#fff' }}>{d}</span>
                      <span className="text-[11px] font-bold" style={{ color: t.muted }}>hours</span>
                      <span className="text-[10px] mt-1.5 px-2 py-0.5 rounded-full" style={{ background: '#00000040', color: t.muted }}>
                        {withDiscord
                          ? `${cp} + Discord`
                          : `${cp} ${cp === 1 ? 'checkpoint' : 'checkpoints'}`}
                      </span>
                    </button>
                  );
                })}
              </div>
              {anyDiscordPlan ? (
                <p className="text-[11px] mb-8" style={{ color: t.muted }}>
                  Durations marked "+ Discord" also require joining our Discord server (first step).
                </p>
              ) : (
                <div className="mb-8" />
              )}

              <label className="block text-sm font-black mb-3">Provider</label>
              <div className="mb-8"><ProviderPicker t={t} providers={providerList} provider={provider} onChange={changeProvider} /></div>

              <div className="rounded-2xl p-5 mb-6" style={box}>
                <CheckpointPlan t={t} total={previewTotal} provider={provider} discord={previewDiscord} />
              </div>

              <PrimaryBtn t={t} onClick={generateKey} disabled={loading || !canCreate}>
                {loading ? 'Processing…' : canCreate ? 'Start checkpoints' : `Active key limit reached (${MAX_KEYS})`}
              </PrimaryBtn>
              <p className="text-[11px] mt-3 text-center" style={{ color: t.muted }}>{keys.length}/{MAX_KEYS} slots used</p>
              <p className="text-[11px] mt-1 text-center" style={{ color: t.muted }}>
                Unfinished keys are deleted automatically after 1 hour without activity.
              </p>
            </div>
          )}

          {/* MY KEYS */}
          {tab === 'mine' && (
            <div>
              <div className="flex items-start justify-between gap-3 mb-6">
                <PageHeader t={t} eyebrow="Dashboard" title="My keys" subtitle={`${keys.length}/${MAX_KEYS} slots used`} />
                <button
                  onClick={() => switchTab('get')}
                  disabled={!canCreate}
                  className="shrink-0 text-xs font-black px-3.5 py-2 rounded-xl transition-colors disabled:opacity-40"
                  style={{ border: `1px solid ${t.accent}66`, color: t.accent, background: `${t.accent}10` }}
                >
                  + New key
                </button>
              </div>

              {keys.length === 0 ? (
                <div className="rounded-2xl py-14 text-center" style={{ border: `1px dashed ${t.border}` }}>
                  <p className="text-sm mb-4" style={{ color: t.muted }}>No keys yet.</p>
                  <button onClick={() => switchTab('get')} className="text-xs px-5 py-2.5 rounded-xl text-black font-black" style={{ background: gradient(t) }}>
                    Get your first key
                  </button>
                </div>
              ) : (
                <>
                  <div className="space-y-2.5 mb-8">
                    {keys.map((k) => {
                      const itemId = getItemId(k);
                      const isReady = isReadyKey(k);
                      const prog = progressOf(k);
                      const active = itemId === selected;
                      return (
                        <div
                          key={itemId}
                          onClick={() => { setSelected(itemId); setError(''); }}
                          className="bh-lift flex items-center gap-3 p-3 rounded-2xl cursor-pointer"
                          style={{ border: `1px solid ${active ? `${t.accent}99` : t.border}`, background: active ? `${t.accent}0d` : t.card }}
                        >
                          <ProgressRing t={t} done={prog.done} total={prog.total} ready={isReady} />
                          <div className="flex-1 min-w-0">
                            <p className={`text-[12px] break-all ${isReady ? 'font-mono text-white' : ''}`} style={isReady ? undefined : { color: t.muted }}>
                              {isReady ? k.key : HIDDEN_TEXT}
                            </p>
                            <p className="text-[10px] mt-0.5" style={{ color: t.muted }}>
                              {k.durationHours} hrs · {isReady
                                ? `until ${formatDate(k.expiresAt)}`
                                : `finish before ${formatDate(k.claimBefore)}`}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <span className="text-[10px] font-black" style={{ color: isReady ? t.accent : t.muted }}>{isReady ? 'Ready' : 'In progress'}</span>
                            <button
                              onClick={(e) => { e.stopPropagation(); setDeleteTarget(itemId); }}
                              className="p-1.5 text-gray-500 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
                              title="Delete key"
                              aria-label="Delete key"
                            >
                              <TrashIcon className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {current && (
                    <div className="rounded-2xl p-5" style={box}>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-bold" style={{ color: t.muted }}>Progress</span>
                        <span className="text-xs font-bold" style={{ color: t.muted }}>{currentProgress.done}/{currentProgress.total} completed</span>
                      </div>
                      <div className="h-2 w-full rounded-full overflow-hidden mb-5" style={{ background: '#00000055' }}>
                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${percent}%`, background: gradient(t) }} />
                      </div>

                      {ready && (
                        <div className="rounded-xl p-3.5 mb-5" style={{ border: `1px solid ${t.accent}44`, background: `${t.accent}0d` }}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-xs break-all select-all" style={{ color: t.accent }}>{current.key}</span>
                            <button
                              onClick={() => copy(current.key, 'key')}
                              className="shrink-0 text-[11px] font-bold text-gray-100 bg-white/10 hover:bg-white/20 px-2.5 py-1 rounded-lg transition-colors"
                            >
                              {copied === 'key' ? 'Copied ✓' : 'Copy'}
                            </button>
                          </div>
                          <p className="text-[11px] mt-2" style={{ color: t.muted }}>Valid until {formatDate(current.expiresAt)}</p>
                          <p className="text-[11px] mt-1" style={{ color: t.muted }}>Devices used: {deviceText(current.deviceCount ?? 0, current.maxDevices ?? 1)}</p>
                        </div>
                      )}

                      <div className="mb-6">
                        <CheckpointPlan
                          t={t}
                          total={current.checkpointsRequired}
                          completed={current.checkpointsCompleted}
                          provider={currentProvider}
                          allDone={ready}
                          discord={currentDiscord}
                        />
                      </div>

                      {/* DISCORD STEP (first step for 24h / 48h keys) */}
                      {!ready && !providersDone && needsDiscordStep && (
                        <>
                          <a
                            href={DISCORD_URL}
                            target="_blank"
                            rel="noreferrer"
                            className="bh-lift flex items-center justify-center gap-2 w-full mb-3 py-3 rounded-xl text-sm font-black"
                            style={{ border: `1px solid ${t.accent}66`, color: t.accent, background: `${t.accent}10` }}
                          >
                            <DiscordIcon className="w-4 h-4" />
                            1. Join our Discord server
                          </a>

                          <PrimaryBtn t={t} onClick={() => joinDiscord(current)} disabled={loading}>
                            {loading ? 'Redirecting…' : '2. Verify Discord'}
                          </PrimaryBtn>

                          <p className="text-[11px] mt-3 text-center leading-relaxed" style={{ color: t.muted }}>
                            Join the server first, then press "Verify Discord" and log in with Discord. We only check that you are a member of our server.
                          </p>
                        </>
                      )}

                      {/* PROVIDER CHECKPOINT STEP (LootLabs or Work.ink, fixed when the key was created) */}
                      {!ready && !providersDone && !needsDiscordStep && (
                        <>
                          <PrimaryBtn t={t} onClick={() => goToProvider(current)} disabled={loading}>
                            {loading
                              ? 'Redirecting…'
                              : `Go to ${currentProvider} checkpoint ${currentDiscord ? current.checkpointsCompleted : current.checkpointsCompleted + 1}/${currentDiscord ? current.checkpointsRequired - 1 : current.checkpointsRequired}`}
                          </PrimaryBtn>

                          {canManualClaim && (
                            <button
                              onClick={() => claimCheckpoint(current)}
                              disabled={loading}
                              className="w-full mt-3 bg-white/10 hover:bg-white/20 text-white font-black py-3 rounded-xl text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {loading ? 'Processing…' : "I'm done (claim checkpoint)"}
                            </button>
                          )}

                          <p className="text-[11px] mt-3 text-center leading-relaxed" style={{ color: t.muted }}>
                            {canManualClaim
                              ? 'Checkpoint not counted yet. Wait a few seconds, then press "Claim checkpoint". If it still fails, press "Go to checkpoint" again.'
                              : 'Finish every step on the ad page. When you are done you will return here automatically and the checkpoint is counted right away.'}
                          </p>

                          {redirectUrl && (
                            <p className="text-[11px] mt-2 text-center" style={{ color: t.muted }}>
                              Not redirected automatically?{' '}
                              <a href={redirectUrl} className="underline font-bold" style={{ color: t.accent }}>Click here</a>
                            </p>
                          )}
                        </>
                      )}

                      {!ready && (
                        <p className="text-[11px] mt-4 text-center" style={{ color: t.muted }}>
                          Unfinished keys are deleted automatically after 1 hour without activity.
                        </p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* CHECK KEY */}
          {tab === 'check' && (
            <div>
              <PageHeader t={t} eyebrow="Lookup" title="Check key" subtitle="Paste a key to see its status and expiration." />

              <div className="flex gap-2 mb-5">
                <input
                  value={checkInput}
                  onChange={(e) => setCheckInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && checkKey()}
                  placeholder="Enter your key"
                  aria-label="Key to check"
                  spellCheck={false}
                  className="flex-1 min-w-0 outline-none rounded-xl px-3.5 py-3 text-sm font-mono placeholder:font-sans placeholder:text-gray-500"
                  style={{ background: '#00000055', border: `1px solid ${t.border}` }}
                  onFocus={(e) => { e.target.style.borderColor = t.accent; }}
                  onBlur={(e) => { e.target.style.borderColor = t.border; }}
                />
                <button
                  onClick={checkKey}
                  disabled={checking || !checkInput.trim()}
                  className="shrink-0 text-black font-black px-5 rounded-xl text-sm disabled:opacity-50"
                  style={{ background: gradient(t) }}
                >
                  {checking ? 'Checking…' : 'Check'}
                </button>
              </div>

              {checkResult && !checkResult.found && (
                <div className="rounded-2xl border border-red-400/30 bg-red-400/5 p-4 text-sm text-red-300">
                  <p className="font-black mb-1">Key not found.</p>
                  <p className="text-xs">Make sure you typed it correctly. The key may also have been deleted or expired.</p>
                </div>
              )}

              {checkResult?.found && (() => {
                const tone = statusTone(checkResult.status);
                return (
                  <div className="rounded-2xl p-5" style={{ border: `1px solid ${tone.bd}`, background: tone.bg }}>
                    <p className="text-sm font-black mb-3" style={{ color: tone.c }}>
                      {checkResult.status === 'expired' ? 'Key expired' : checkResult.status === 'ready' ? 'Key valid and ready to use' : 'Checkpoints not completed yet'}
                    </p>
                    <p className={`text-xs break-all mb-4 ${checkResult.status === 'ready' ? 'font-mono text-white' : ''}`} style={checkResult.status === 'ready' ? undefined : { color: t.muted }}>
                      {checkResult.status === 'ready' ? checkResult.key : HIDDEN_TEXT}
                    </p>
                    <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
                      {checkResult.durationHours != null && (
                        <><dt style={{ color: t.muted }}>Duration</dt><dd className="text-white text-right">{checkResult.durationHours} hrs</dd></>
                      )}
                      {checkResult.expiresAt && (
                        <><dt style={{ color: t.muted }}>Valid until</dt><dd className="text-white text-right">{formatDate(checkResult.expiresAt)}</dd></>
                      )}
                      {checkResult.total != null && checkResult.status !== 'expired' && (
                        <><dt style={{ color: t.muted }}>Checkpoints</dt><dd className="text-white text-right">{checkResult.done}/{checkResult.total}</dd></>
                      )}
                      {checkResult.status !== 'expired' && (
                        <>
                          <dt style={{ color: t.muted }}>Devices (HWID)</dt>
                          <dd className="text-right font-bold" style={{ color: checkResult.devices > 0 ? t.accent : '#fcd34d' }}>
                            {checkResult.devices > 0
                              ? deviceText(checkResult.devices, checkResult.maxDevices)
                              : `Not locked yet (max ${checkResult.maxDevices === 0 ? '∞' : checkResult.maxDevices})`}
                          </dd>
                        </>
                      )}
                    </dl>
                  </div>
                );
              })()}
            </div>
          )}

          {/* SCRIPT */}
          {tab === 'script' && (
            <div>
              <PageHeader t={t} eyebrow="Loader" title="Loader script" subtitle="Copy the script, paste it into your executor, then enter your key in the BOKHUB window." />

              <div className="rounded-2xl p-4 mb-4" style={box}>
                <div className="flex justify-between items-center mb-3">
                  <span className="text-sm font-black">Script</span>
                  <button
                    onClick={() => copy(LOADER, 'script')}
                    className="text-[11px] font-bold bg-white/10 hover:bg-white/20 text-gray-100 px-2.5 py-1 rounded-lg transition-colors"
                  >
                    {copied === 'script' ? 'Copied ✓' : 'Copy script'}
                  </button>
                </div>
                <div className="rounded-xl p-3 font-mono text-[11px] break-all select-all" style={{ background: '#00000066', border: `1px solid ${t.border}`, color: t.accent }}>
                  {LOADER}
                </div>
              </div>

              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noreferrer"
                className="bh-lift flex items-center gap-3 rounded-2xl p-4"
                style={box}
              >
                <DiscordIcon className="w-6 h-6" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-black">Join the BOKHUB Discord</p>
                  <p className="text-[11px] mt-0.5" style={{ color: t.muted }}>Script updates, support, and the latest news.</p>
                </div>
                <span className="text-[11px] font-bold" style={{ color: t.accent }}>Open</span>
              </a>
            </div>
          )}
        </div>
      )}

      <div className="mt-14 rounded-2xl p-4 flex items-center justify-between gap-4" style={box}>
        <p className="text-xs leading-relaxed" style={{ color: t.muted }}>
          Having trouble getting your key? Join our Discord and ask for help.
        </p>
        <a
          href={DISCORD_URL}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 text-xs font-bold px-3.5 py-2 rounded-xl hover:bg-white/5 transition-colors"
          style={{ border: `1px solid ${t.border}`, color: '#e5e7eb' }}
        >
          Discord
        </a>
      </div>
    </PageShell>
  );
}