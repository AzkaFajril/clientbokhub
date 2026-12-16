import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { API } from '../utils/api';

const games = [
  { name: 'ABOVE', status: 'Working', img: '/above.jpg' },
  { name: 'Murder Mystery 2', status: 'Working', img: '/m22.jpg' },
  { name: 'blade ball', status: 'Fixing', img: '/bb.jpg' },
  { name: 'Throw Food For Animals', status: 'Working', img: '/Throw Food For Animals.jpg' },
  { name: 'Break and Steal an Egg', status: 'Working', img: '/Break and Steal an Egg.jpg' },
{ name: 'Rob Rush.jpg', status: 'Working', img: '/robrush.jpg' },
];

const nf = new Intl.NumberFormat('en-US');

const THEMES = {
  emerald: { bg: '#050806', card: '#0d1a13', border: '#1e3a2b', accent: '#8bff5e', accent2: '#4ade80', muted: '#9ca3af' },
  violet: { bg: '#090713', card: '#151022', border: '#33245c', accent: '#a78bfa', accent2: '#ec4899', muted: '#aaa0bd' },
  ocean: { bg: '#041014', card: '#08202a', border: '#164e63', accent: '#22d3ee', accent2: '#60a5fa', muted: '#94a3b8' },
  sunset: { bg: '#120806', card: '#21100a', border: '#7c2d12', accent: '#fb923c', accent2: '#facc15', muted: '#c4a48f' },
};

/* Works whether API is ".../api" or just the server origin. */
const publicStatsUrl = () => {
  const base = String(API || '').replace(/\/$/, '');
  return /\/api$/.test(base) ? `${base}/public/stats` : `${base}/api/public/stats`;
};

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ */
/* Count-up number                                                     */
/* ------------------------------------------------------------------ */
function useCountUp(target, ms = 900) {
  const [value, setValue] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    if (target === null || target === undefined) return undefined;
    if (prefersReducedMotion()) { setValue(target); prev.current = target; return undefined; }
    const from = prev.current;
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - p) ** 3;
      setValue(Math.round(from + (target - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else prev.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

function Sparkline({ data, color, label }) {
  const W = 132; const H = 36; const P = 3;
  const max = Math.max(1, ...data.map((d) => d.clicks));
  const x = (i) => P + (i / Math.max(1, data.length - 1)) * (W - P * 2);
  const y = (v) => H - P - (v / max) * (H - P * 2);
  const line = data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.clicks).toFixed(1)}`).join(' ');
  const area = `${line} L${x(data.length - 1)},${H} L${x(0)},${H} Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label={label}>
      <path d={area} fill={color} opacity="0.15" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(data.length - 1)} cy={y(data[data.length - 1].clicks)} r="3" fill={color} />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* 3D key scene (three.js)                                             */
/* ------------------------------------------------------------------ */
function KeyScene({ t, fallbackImg }) {
  const mountRef = useRef(null);
  const apiRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => { apiRef.current?.applyTheme(t); }, [t]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (e) {
      setFailed(true);
      return undefined;
    }

    const reduce = prefersReducedMotion();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;outline:none';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    camera.position.set(0, 0.2, 10);

    /* reflections */
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    /* lights */
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.4);
    keyLight.position.set(3, 4, 5);
    const rimA = new THREE.PointLight(t.accent, 40, 0, 2);
    rimA.position.set(-4.5, -1, 3);
    const rimB = new THREE.PointLight(t.accent2, 40, 0, 2);
    rimB.position.set(4.5, 2.5, -2);
    scene.add(keyLight, rimA, rimB);

    /* materials */
    const metal = new THREE.MeshPhysicalMaterial({
      color: t.accent, metalness: 1, roughness: 0.22, clearcoat: 0.7, clearcoatRoughness: 0.18, envMapIntensity: 1.25,
    });
    const gemMat = new THREE.MeshStandardMaterial({
      color: t.accent2, emissive: t.accent2, emissiveIntensity: 1.6, roughness: 0.2, metalness: 0.1, flatShading: true,
    });
    const ringMat = new THREE.MeshBasicMaterial({ color: t.accent, transparent: true, opacity: 0.4 });
    const ringMat2 = new THREE.MeshBasicMaterial({ color: t.accent2, transparent: true, opacity: 0.35 });
    const dotMat = new THREE.MeshBasicMaterial({ color: t.accent2 });
    const dotMat2 = new THREE.MeshBasicMaterial({ color: t.accent });
    const pointsMat = new THREE.PointsMaterial({
      color: t.accent, size: 0.045, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
    });

    const disposables = [metal, gemMat, ringMat, ringMat2, dotMat, dotMat2, pointsMat, envTex];
    const geo = (g) => { disposables.push(g); return g; };

    /* ---- the key ---- */
    const keyG = new THREE.Group();

    const bowShape = new THREE.Shape();
    bowShape.absarc(0, 0, 1.15, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.52, 0, Math.PI * 2, true);
    bowShape.holes.push(hole);
    const bowGeo = geo(new THREE.ExtrudeGeometry(bowShape, {
      depth: 0.3, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.09, bevelSegments: 8, curveSegments: 96,
    }));
    bowGeo.center();
    const bow = new THREE.Mesh(bowGeo, metal);
    bow.position.x = -1.8;
    keyG.add(bow);

    const shaft = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.17, 0.17, 3.8, 40)), metal);
    shaft.rotation.z = Math.PI / 2;
    shaft.position.x = 1.1;
    keyG.add(shaft);

    [-0.15, 0.2].forEach((px) => {
      const collar = new THREE.Mesh(geo(new THREE.TorusGeometry(0.25, 0.07, 20, 48)), metal);
      collar.rotation.y = Math.PI / 2;
      collar.position.x = px;
      keyG.add(collar);
    });

    [[2.7, -0.46, 0.82], [2.2, -0.36, 0.62], [1.72, -0.28, 0.46]].forEach(([px, py, h]) => {
      const tooth = new THREE.Mesh(geo(new RoundedBoxGeometry(0.34, h, 0.22, 4, 0.05)), metal);
      tooth.position.set(px, py, 0);
      keyG.add(tooth);
    });

    const gem = new THREE.Mesh(geo(new THREE.IcosahedronGeometry(0.27, 1)), gemMat);
    gem.position.x = -1.8;
    keyG.add(gem);

    keyG.rotation.z = -0.32;

    /* ---- orbit rings ---- */
    const orbitA = new THREE.Group();
    const ringA = new THREE.Mesh(geo(new THREE.TorusGeometry(3.5, 0.014, 8, 200)), ringMat);
    const dotA = new THREE.Mesh(geo(new THREE.SphereGeometry(0.075, 16, 16)), dotMat);
    dotA.position.set(3.5, 0, 0);
    orbitA.add(ringA, dotA);
    orbitA.rotation.x = 1.15;
    orbitA.rotation.y = 0.35;

    const orbitB = new THREE.Group();
    const ringB = new THREE.Mesh(geo(new THREE.TorusGeometry(3.05, 0.012, 8, 200)), ringMat2);
    const dotB = new THREE.Mesh(geo(new THREE.SphereGeometry(0.06, 16, 16)), dotMat2);
    dotB.position.set(-3.05, 0, 0);
    orbitB.add(ringB, dotB);
    orbitB.rotation.x = -0.5;
    orbitB.rotation.y = -0.9;

    /* ---- particles ---- */
    const COUNT = 280;
    const pos = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i += 1) {
      const r = 3.4 + Math.random() * 3.2;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.7;
      pos[i * 3 + 2] = r * Math.cos(ph) - 1;
    }
    const pGeo = geo(new THREE.BufferGeometry());
    pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const points = new THREE.Points(pGeo, pointsMat);

    /* ---- ground glow ---- */
    const gc = document.createElement('canvas');
    gc.width = 256; gc.height = 256;
    const gctx = gc.getContext('2d');
    const grad = gctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.25)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 256, 256);
    const glowTex = new THREE.CanvasTexture(gc);
    const glowMat = new THREE.MeshBasicMaterial({
      map: glowTex, color: t.accent, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    disposables.push(glowTex, glowMat);
    const glow = new THREE.Mesh(geo(new THREE.PlaneGeometry(1, 1)), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = -2.5;
    glow.scale.set(8, 8, 1);

    const rig = new THREE.Group();
    rig.add(keyG, orbitA, orbitB);
    scene.add(rig, points, glow);

    /* ---- interaction state ---- */
    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    let spinTarget = 0;
    let spin = 0;
    let time = 0;
    let visible = true;
    let raf = 0;
    const clock = new THREE.Clock();

    const renderOnce = () => {
      rig.rotation.y = Math.sin(time * 0.6) * 0.45 + pointer.x * 0.6 + spin;
      rig.rotation.x = pointer.y * 0.28 + Math.sin(time * 0.8) * 0.05;
      rig.position.y = Math.sin(time * 1.2) * 0.18;
      renderer.render(scene, camera);
    };

    const frame = () => {
      raf = requestAnimationFrame(frame);
      if (!visible || document.hidden) { clock.getDelta(); return; }
      const dt = Math.min(clock.getDelta(), 0.05);
      time += dt;
      pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 5);
      pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 5);
      spin += (spinTarget - spin) * Math.min(1, dt * 3.5);
      gem.rotation.y += dt * 1.4;
      gem.rotation.x += dt * 0.6;
      gem.scale.setScalar(1 + Math.sin(time * 2.4) * 0.07);
      orbitA.rotation.z += dt * 0.45;
      orbitB.rotation.z -= dt * 0.32;
      points.rotation.y += dt * 0.04;
      renderOnce();
    };

    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.position.z = Math.min(16, Math.max(9.2, 12.7 / camera.aspect));
      camera.updateProjectionMatrix();
      renderOnce();
    };

    const onMove = (e) => {
      const r = mount.getBoundingClientRect();
      pointer.tx = ((e.clientX - r.left) / r.width - 0.5) * 2;
      pointer.ty = ((e.clientY - r.top) / r.height - 0.5) * 2;
      if (reduce) { pointer.x = pointer.tx; pointer.y = pointer.ty; renderOnce(); }
    };
    const onLeave = () => {
      pointer.tx = 0; pointer.ty = 0;
      if (reduce) { pointer.x = 0; pointer.y = 0; renderOnce(); }
    };
    const onClick = () => {
      spinTarget += Math.PI * 2;
      if (reduce) { spin = spinTarget; renderOnce(); }
    };

    mount.addEventListener('pointermove', onMove);
    mount.addEventListener('pointerleave', onLeave);
    mount.addEventListener('click', onClick);

    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; }, { threshold: 0.01 });
    io.observe(mount);

    resize();
    if (!reduce) frame();

    apiRef.current = {
      applyTheme(th) {
        metal.color.set(th.accent);
        gemMat.color.set(th.accent2);
        gemMat.emissive.set(th.accent2);
        ringMat.color.set(th.accent);
        ringMat2.color.set(th.accent2);
        dotMat.color.set(th.accent2);
        dotMat2.color.set(th.accent);
        pointsMat.color.set(th.accent);
        glowMat.color.set(th.accent);
        rimA.color.set(th.accent);
        rimB.color.set(th.accent2);
        if (reduce) renderOnce();
      },
    };

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mount.removeEventListener('pointermove', onMove);
      mount.removeEventListener('pointerleave', onLeave);
      mount.removeEventListener('click', onClick);
      disposables.forEach((d) => d.dispose && d.dispose());
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
      apiRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) {
    return <img src={fallbackImg} alt="ABOVE" className="w-full h-full object-cover" />;
  }
  return (
    <div
      ref={mountRef}
      role="img"
      aria-label="Interactive 3D key. Move your pointer to tilt it, click to spin."
      style={{ position: 'absolute', inset: 0, cursor: 'pointer', touchAction: 'pan-y' }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
export default function HomePage() {
  const loaderScript = `loadstring(game:HttpGet("https://raw.githubusercontent.com/AzkaFajril/123123213/refs/heads/main/rbx.lua"))()`;

  const [theme, setTheme] = useState(localStorage.getItem('bokhubTheme') || 'emerald');
  const [copied, setCopied] = useState(false);
  const [stats, setStats] = useState(null);
  const [statsError, setStatsError] = useState(false);

  const t = THEMES[theme] || THEMES.emerald;

  useEffect(() => {
    const sync = () => setTheme(localStorage.getItem('bokhubTheme') || 'emerald');
    window.addEventListener('storage', sync);
    const timer = setInterval(sync, 1500);
    return () => { window.removeEventListener('storage', sync); clearInterval(timer); };
  }, []);

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const res = await fetch(publicStatsUrl());
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!alive) return;
        const last7 = Array.isArray(data.last7) ? data.last7 : [];
        setStats({
          total: Number(data.totalGetKeyClicks) || 0,
          today: Number(data.todayGetKeyClicks) || 0,
          last7: last7.map((d) => ({ date: d.date, clicks: Number(d.clicks) || 0 })),
        });
        setStatsError(false);
      } catch (e) {
        if (alive) setStatsError(true);
      }
    }
    load();
    const timer = setInterval(load, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const shownTotal = useCountUp(stats ? stats.total : null);

  const copyLoader = async () => {
    try {
      await navigator.clipboard.writeText(loaderScript);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      setCopied(false);
    }
  };

  const box = { background: t.card, border: `1px solid ${t.border}` };

  const steps = [
    { n: 1, title: 'Get a key', text: 'Finish a few quick checkpoints. Free keys last from 6 to 48 hours.', to: '/key', cta: 'Get Key' },
    { n: 2, title: 'Copy the loader', text: 'One line that works in any supported executor.', action: copyLoader, cta: copied ? 'Copied!' : 'Copy loader' },
    { n: 3, title: 'Paste and play', text: 'Run it, enter your key in the BOKHUB window, and you are in.', to: '/premium', cta: 'Need more? Go Premium' },
  ];

  return (
    <div
      style={{
        minHeight: '100vh',
        color: '#fff',
        background: `radial-gradient(circle at top left, ${t.accent}22, transparent 35%), ${t.bg}`,
      }}
    >
      <style>{`
        .bh-btn{transition:.2s ease}.bh-btn:hover{transform:translateY(-2px)}
        .bh-game{transition:.2s ease}.bh-game:hover{transform:translateY(-6px)}
        .bh-game img{transition:.3s ease}.bh-game:hover img{transform:scale(1.08)}
        .bh-step{transition:.2s ease}.bh-step:hover{transform:translateY(-4px)}
        @keyframes bhFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
        @keyframes bhPulse{0%,100%{opacity:1}50%{opacity:.4}}
        @media(max-width:768px){.bh-hero,.bh-stats,.bh-steps{grid-template-columns:1fr!important}}
        @media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
      `}</style>

      <div className="max-w-6xl mx-auto px-4 py-12 md:py-16">
        {/* HERO */}
        <section className="bh-hero grid items-center gap-12 mb-24" style={{ gridTemplateColumns: '1.05fr .95fr' }}>
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs mb-6" style={{ ...box, color: t.muted }}>
              <span className="w-2 h-2 rounded-full" style={{ background: t.accent }} />
              BOKHUB × Roblox
            </div>

            <h1 className="text-5xl md:text-7xl font-black tracking-tight mb-6" style={{ lineHeight: 1.1 }}>
  <span className="block">Clean loader.</span>
  <span
    className="block"
    style={{
      backgroundImage: `linear-gradient(135deg, ${t.accent}, ${t.accent2})`,
      WebkitBackgroundClip: 'text',
      backgroundClip: 'text',
      WebkitTextFillColor: 'transparent',
      color: 'transparent',
      lineHeight: 1.18,
      paddingBottom: '0.14em',
      marginBottom: '-0.06em',
    }}
  >
    Fast access.
  </span>
</h1>

            <p className="text-base md:text-lg leading-relaxed mb-8 max-w-lg" style={{ color: t.muted }}>
              Get a free key, copy the loader, and start playing with a smoother interface built for speed.
            </p>

            <div className="flex flex-wrap gap-3 mb-6">
              <Link
                to="/key"
                className="bh-btn font-black py-3 px-6 rounded-xl text-black"
                style={{ background: `linear-gradient(135deg, ${t.accent}, ${t.accent2})`, boxShadow: `0 18px 50px ${t.accent}33` }}
              >
                Get Key
              </Link>
              <Link to="/premium" className="bh-btn font-black py-3 px-6 rounded-xl" style={{ ...box, color: t.accent }}>
                Get Premium
              </Link>
            </div>

            {/* STATS */}
            <div className="bh-stats grid gap-3 mb-5" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="rounded-2xl p-4" style={box}>
                <p className="text-xs font-bold mb-1 flex items-center gap-2" style={{ color: t.muted }}>
                  Total Get Key
                  {stats && !statsError && (
                    <span className="inline-flex items-center gap-1" style={{ color: t.accent }}>
                      <i className="w-1.5 h-1.5 rounded-full" style={{ background: t.accent, animation: 'bhPulse 1.8s ease-in-out infinite' }} />
                      live
                    </span>
                  )}
                </p>
                <h3 className="text-3xl font-black" aria-live="polite">
                  {stats ? nf.format(shownTotal) : statsError ? '—' : 'Loading…'}
                </h3>
                <div className="flex items-end justify-between gap-2 mt-1">
                  <p className="text-xs" style={{ color: t.muted }}>
                    {stats ? `+${nf.format(stats.today)} today` : statsError ? 'Stats unavailable' : 'All-time key claims'}
                  </p>
                  {stats && stats.last7.length > 1 && (
                    <Sparkline data={stats.last7} color={t.accent} label="Get Key clicks over the last 7 days" />
                  )}
                </div>
              </div>
             <div className="rounded-2xl p-4" style={box}>
  <a href="#games">
    <p className="text-xs font-bold mb-1" style={{ color: t.muted }}>Status Script</p>
    <h3 className="text-3xl font-black" style={{ color: t.accent }}>Working</h3>
  </a>
</div>
            </div>

            {/* LOADER */}
            <div className="rounded-2xl p-4" style={box}>
              <div className="flex justify-between items-center mb-3">
                <span className="text-xs font-bold" style={{ color: t.muted }}>Loader script</span>
                <button
                  onClick={copyLoader}
                  className="text-xs font-bold px-3 py-1 rounded-lg"
                  style={{ background: '#00000055', border: `1px solid ${t.border}`, color: '#fff' }}
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <div className="rounded-xl p-3 font-mono text-xs break-all" style={{ background: '#00000066', border: `1px solid ${t.border}`, color: t.accent }}>
                {loaderScript}
              </div>
              <p className="text-xs mt-3" style={{ color: t.muted }}>
                Paste it into your executor, then enter your key in the BOKHUB window.
              </p>
            </div>
          </div>

          {/* 3D KEY */}
          <div className="relative">
            <div
              className="relative rounded-[32px] overflow-hidden"
              style={{
                ...box,
                height: 'min(520px, 90vw)',
                minHeight: 340,
                background: `radial-gradient(circle at 50% 42%, ${t.accent}30, transparent 62%), ${t.card}`,
                boxShadow: `0 40px 120px #00000088, 0 0 80px ${t.accent}22`,
              }}
            >
              <KeyScene t={t} fallbackImg="/above.jpg" />

              <div
                className="absolute top-4 left-4 px-3 py-1.5 rounded-full text-xs font-black pointer-events-none"
                style={{ background: '#00000088', border: `1px solid ${t.border}`, backdropFilter: 'blur(8px)', animation: 'bhFloat 3.4s ease-in-out infinite' }}
              >
                HWID protected
              </div>
              <div
                className="absolute bottom-4 right-4 px-3 py-1.5 rounded-full text-xs font-black pointer-events-none"
                style={{ background: '#00000088', border: `1px solid ${t.border}`, backdropFilter: 'blur(8px)', animation: 'bhFloat 3.9s ease-in-out infinite' }}
              >
                Instant access
              </div>
              <div
                className="absolute bottom-4 left-4 text-[11px] pointer-events-none"
                style={{ color: t.muted }}
              >
                Move to tilt · click to spin
              </div>
            </div>
          </div>
        </section>

        {/* GAMES */}
        <section className="mb-20">
          <div className="flex justify-between items-end gap-4 mb-6">
            <div id="games" className="flex-1 scroll-mt-24">
  <p className="text-xs font-black uppercase tracking-widest mb-2" style={{ color: t.accent }}>Library</p>
  <h2 className="text-3xl md:text-4xl font-black">Supported Games</h2>
</div>
            <p className="text-sm max-w-sm" style={{ color: t.muted }}>Clean cards, hover depth, clear status.</p>
          </div>

          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
            {games.map((g) => (
              <div key={g.name} className="bh-game rounded-2xl overflow-hidden cursor-pointer" style={box}>
                <div className="h-36 relative overflow-hidden">
                  <img src={g.img} alt={g.name} className="w-full h-full object-cover" />
                  <div className="absolute top-2 left-2 text-black text-[10px] font-black px-2 py-1 rounded-full flex items-center gap-1" style={{ background: t.accent }}>
                    <span className="w-1.5 h-1.5 bg-black rounded-full" />
                    {g.status}
                  </div>
                </div>
                <div className="p-4">
                  <h3 className="font-black mb-1">{g.name}</h3>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* STEPS */}
        <section className="py-12" style={{ borderTop: `1px solid ${t.border}` }}>
          <div className="text-center mb-10">
            <p className="text-xs font-black uppercase tracking-widest mb-2" style={{ color: t.accent }}>Start now</p>
            <h2 className="text-3xl md:text-4xl font-black mb-3">From zero to in-game</h2>
            <p style={{ color: t.muted }}>Three easy steps to get started.</p>
          </div>

          <div className="bh-steps grid gap-4" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {steps.map((s) => (
              <div key={s.n} className="bh-step rounded-2xl p-6 flex flex-col" style={box}>
                <div
                  className="w-9 h-9 rounded-full flex items-center justify-center font-black text-black mb-4"
                  style={{ background: `linear-gradient(135deg, ${t.accent}, ${t.accent2})` }}
                >
                  {s.n}
                </div>
                <h3 className="font-black text-lg mb-2">{s.title}</h3>
                <p className="text-sm mb-5 flex-1" style={{ color: t.muted }}>{s.text}</p>
                {s.to ? (
                  <Link to={s.to} className="bh-btn text-sm font-black self-start" style={{ color: t.accent }}>{s.cta}</Link>
                ) : (
                  <button onClick={s.action} className="bh-btn text-sm font-black self-start" style={{ color: t.accent }}>{s.cta}</button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}