import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { AlertCircle, ArrowRight, Globe, Lightbulb, LineChart, ScanFace, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import clipMalo from './assets/malo.mp4';
import clipMedio from './assets/medio.mp4';
import clipViral1 from './assets/viral1.mp4';
import clipViral2 from './assets/viral2.mp4';
import clipViral3 from './assets/viral3.mp4';
import logo from './logo.png';
import { supabase } from './supabaseClient';
import { useAutoTranslate } from './useAutoTranslate';

const CLIPS = [
  { id: 'v1', src: clipViral1, score: 92 },
  { id: 'm1', src: clipMedio, score: 62 },
  { id: 'v2', src: clipViral2, score: 88 },
  { id: 'b1', src: clipMalo, score: 24 },
  { id: 'v3', src: clipViral3, score: 84 },
  { id: 'v4', src: clipViral1, score: 95 },
  { id: 'm2', src: clipMedio, score: 58 },
  { id: 'v5', src: clipViral2, score: 90 },
];

const tier = (s) =>
  s >= 75 ? { color: '#34d399', label: 'Viral' } : s >= 50 ? { color: '#fbbf24', label: 'Medio' } : { color: '#fb7185', label: 'Bajo' };

// Curva de retención aproximada según el puntaje: cuanto más alto, menos cae.
function retentionPath(score, seed) {
  const pts = [];
  const drop = 1 - score / 100;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const wobble = Math.sin((i + seed) * 1.7) * 0.025;
    const y = 1 - drop * Math.pow(t, 0.45) - (1 - drop) * 0.18 * t + wobble;
    pts.push([t * 100, 4 + (1 - Math.max(0.05, Math.min(1, y))) * 24]);
  }
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return { line, area: `${line} L100 30 L0 30 Z` };
}

function useIsWide() {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

function ClipCard({ clip, index, className = '' }) {
  const t = tier(clip.score);
  const { line, area } = retentionPath(clip.score, index);
  const gid = `vl-g-${clip.id}-${index}`;
  return (
    <div className={`vl-clip ${className}`} style={{ '--d': `${0.15 + (index % 8) * 0.07}s` }}>
      <video src={clip.src} muted loop autoPlay playsInline preload="metadata" />
      <div className="vl-clip-shade" />
      <span className="vl-score vl-mono">
        <i style={{ background: t.color, boxShadow: `0 0 10px ${t.color}` }} />
        {clip.score}
        <em>{t.label}</em>
      </span>
      <div className="vl-ret">
        <small className="vl-mono">Retención</small>
        <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor={t.color} stopOpacity="0.35" />
              <stop offset="1" stopColor={t.color} stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gid})`} />
          <path d={line} fill="none" stroke={t.color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
        </svg>
      </div>
    </div>
  );
}

const CSS = `
.vl {
  --bg: #020203; --ink: #f4f4f5; --mut: #a1a1aa; --dim: #71717a;
  --em: #10b981; --em-2: #34d399; --line: rgba(255,255,255,0.08);
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  font-family: 'Geist', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  letter-spacing: -0.011em; -webkit-font-smoothing: antialiased; -webkit-tap-highlight-color: transparent;
  background: var(--bg); color: var(--ink);
}
.vl-mono { font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.02em; }

/* Fondo */
.vl-amb { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 0; }
.vl-amb .b { position: absolute; border-radius: 9999px; filter: blur(90px); }
.vl-amb .b1 { width: 70vmax; height: 70vmax; left: -25vmax; top: -40vmax; background: radial-gradient(circle, rgba(16,185,129,.22), transparent 62%); animation: vl-drift 26s var(--ease) infinite alternate; }
.vl-amb .b2 { width: 50vmax; height: 50vmax; right: -22vmax; bottom: -20vmax; background: radial-gradient(circle, rgba(168,85,247,.12), transparent 62%); animation: vl-drift 32s var(--ease) infinite alternate-reverse; }
.vl-amb .grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px); background-size: 56px 56px; -webkit-mask-image: radial-gradient(ellipse 80% 60% at 50% 30%, #000 20%, transparent 75%); mask-image: radial-gradient(ellipse 80% 60% at 50% 30%, #000 20%, transparent 75%); }
.vl-amb .grain { position: absolute; inset: -50%; opacity: .05; background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E"); }
@keyframes vl-drift { to { transform: translate3d(6vmax, 4vmax, 0) scale(1.08); } }

/* Entradas */
.vl-in { opacity: 0; animation: vl-rise .9s var(--ease) forwards; animation-delay: var(--d, 0s); }
@keyframes vl-rise { from { opacity: 0; transform: translateY(18px); filter: blur(6px); } to { opacity: 1; transform: none; filter: none; } }

/* Barra */
.vl-brand { display: flex; align-items: center; gap: 10px; font-weight: 600; letter-spacing: .14em; font-size: 13px; }
.vl-brand img { width: 30px; height: 30px; object-fit: contain; filter: drop-shadow(0 0 14px rgba(16,185,129,.45)); }
.vl-lang { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid rgba(255,255,255,.1); background: rgba(12,12,14,.72); backdrop-filter: blur(14px); color: var(--mut); font-size: 12px; font-weight: 600; transition: border-color .2s, color .2s, transform .15s; }
.vl-lang:hover { color: var(--ink); border-color: rgba(255,255,255,.16); }
.vl-lang:active { transform: scale(.96); }

/* Clips */
.vl-clip { position: relative; flex: none; overflow: hidden; border-radius: 20px; background: #0b0b0d; box-shadow: 0 0 0 1px rgba(255,255,255,.08) inset, 0 30px 60px -20px rgba(0,0,0,.8); opacity: 0; animation: vl-card .9s var(--ease) forwards; animation-delay: var(--d); }
@keyframes vl-card { from { opacity: 0; transform: translateY(26px) scale(.94); } to { opacity: 1; transform: none; } }
.vl-clip video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.vl-clip::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: 0 0 0 1px rgba(255,255,255,.08) inset; pointer-events: none; }
.vl-clip-shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(0,0,0,.45) 0%, transparent 26%, transparent 52%, rgba(0,0,0,.85) 100%); }
.vl-score { position: absolute; top: 10px; left: 10px; display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 9px 0 8px; border-radius: 999px; background: rgba(10,10,12,.55); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,.12); font-size: 11.5px; font-weight: 600; color: #fff; font-variant-numeric: tabular-nums; }
.vl-score i { width: 6px; height: 6px; border-radius: 9px; }
.vl-score em { font-style: normal; font-weight: 500; color: rgba(255,255,255,.6); font-size: 10.5px; }
.vl-ret { position: absolute; left: 10px; right: 10px; bottom: 10px; }
.vl-ret small { display: block; font-size: 9.5px; text-transform: uppercase; color: rgba(255,255,255,.55); margin-bottom: 4px; }
.vl-ret svg { display: block; width: 100%; height: 30px; }

/* Carrusel horizontal (celular) */
.vl-strip { overflow: hidden; -webkit-mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); mask-image: linear-gradient(90deg, transparent, #000 12%, #000 88%, transparent); }
.vl-track { display: flex; width: max-content; gap: 12px; padding: 18px 6px 26px; animation: vl-x 48s linear infinite; animation-delay: 1s; }
.vl-track .vl-clip { width: 132px; height: 236px; }
.vl-track .vl-clip:nth-child(even) { margin-top: 26px; }
@keyframes vl-x { to { transform: translate3d(-50%, 0, 0); } }

/* Columnas verticales (escritorio) */
.vl-wall { position: relative; height: 100vh; display: flex; gap: 16px; justify-content: center; transform: perspective(1400px) rotateY(-14deg) rotateX(6deg); transform-origin: left center; -webkit-mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent); }
.vl-col { display: flex; flex-direction: column; gap: 16px; animation: vl-y 60s linear infinite; }
.vl-col.r { animation-direction: reverse; margin-top: -120px; }
.vl-col.s { animation-duration: 75s; margin-top: 60px; }
.vl-col .vl-clip { width: 190px; height: 338px; }
@keyframes vl-y { to { transform: translate3d(0, -50%, 0); } }

/* Texto */
.vl-eyebrow { display: inline-flex; align-items: center; gap: 8px; height: 28px; padding: 0 12px 0 10px; border-radius: 999px; border: 1px solid rgba(16,185,129,.25); background: rgba(16,185,129,.07); color: var(--em-2); font-size: 11px; font-weight: 500; text-transform: uppercase; }
.vl-eyebrow i { position: relative; width: 6px; height: 6px; border-radius: 9px; background: var(--em-2); }
.vl-eyebrow i::after { content: ''; position: absolute; inset: -4px; border-radius: 9px; border: 1px solid var(--em-2); animation: vl-ping 2.2s var(--ease) infinite; }
@keyframes vl-ping { from { opacity: .9; transform: scale(.4); } to { opacity: 0; transform: scale(1.6); } }
.vl-h1 { font-weight: 600; letter-spacing: -0.045em; line-height: 1.02; font-size: clamp(34px, 9.4vw, 46px); text-wrap: balance; }
.vl-h1 .g { background: linear-gradient(100deg, #6ee7b7 0%, #10b981 45%, #a7f3d0 100%); -webkit-background-clip: text; background-clip: text; color: transparent; }
.vl-h1 .m { color: #52525b; }
.vl-sub { color: var(--mut); font-size: 15px; line-height: 1.55; text-wrap: pretty; }

.vl-feats { display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); border-radius: 16px; background: rgba(255,255,255,.02); overflow: hidden; }
.vl-feats > div { padding: 12px 10px; display: flex; flex-direction: column; gap: 8px; }
.vl-feats > div + div { border-left: 1px solid var(--line); }
.vl-feats svg { color: var(--em-2); }
.vl-feats b { font-size: 12.5px; font-weight: 600; color: var(--ink); letter-spacing: -0.01em; }
.vl-feats small { font-size: 10px; color: var(--dim); text-transform: uppercase; }

/* Botón */
.vl-cta { position: relative; isolation: isolate; width: 100%; height: 58px; border-radius: 18px; padding: 1px; background: conic-gradient(from var(--vl-ang), rgba(52,211,153,.0) 0deg, rgba(52,211,153,.9) 60deg, rgba(255,255,255,.0) 120deg, rgba(255,255,255,0) 360deg); animation: vl-spin 4.5s linear infinite; box-shadow: 0 18px 50px -14px rgba(16,185,129,.45); transition: transform .15s var(--ease), box-shadow .3s; }
@property --vl-ang { syntax: '<angle>'; initial-value: 0deg; inherits: false; }
@keyframes vl-spin { to { --vl-ang: 360deg; } }
.vl-cta > span { position: relative; height: 100%; width: 100%; border-radius: 17px; background: #fafafa; color: #09090b; display: flex; align-items: center; justify-content: center; gap: 12px; font-weight: 600; font-size: 15.5px; letter-spacing: -0.015em; overflow: hidden; }
.vl-cta > span::before { content: ''; position: absolute; inset: 0; background: linear-gradient(105deg, transparent 35%, rgba(16,185,129,.16) 50%, transparent 65%); transform: translateX(-100%); transition: transform .8s var(--ease); }
.vl-cta:hover > span::before { transform: translateX(100%); }
.vl-cta:hover { box-shadow: 0 22px 60px -12px rgba(16,185,129,.6); }
.vl-cta:active { transform: scale(.985); }
.vl-cta:disabled { cursor: default; opacity: .85; }
.vl-cta .arr { position: absolute; right: 18px; color: #71717a; transition: transform .25s var(--ease), color .25s; }
.vl-cta:hover .arr { transform: translateX(3px); color: #09090b; }
.vl-spin { width: 18px; height: 18px; border-radius: 99px; border: 2px solid rgba(0,0,0,.15); border-top-color: #09090b; animation: vl-rot .8s linear infinite; }
@keyframes vl-rot { to { transform: rotate(360deg); } }

.vl-err { display: flex; gap: 10px; align-items: flex-start; padding: 12px 14px; border-radius: 14px; background: rgba(244,63,94,.08); border: 1px solid rgba(244,63,94,.22); color: #fda4af; font-size: 13px; line-height: 1.45; text-align: left; }
.vl-legal { font-size: 11.5px; color: var(--dim); line-height: 1.6; }
.vl-legal a { color: var(--mut); text-decoration: underline; text-decoration-color: rgba(255,255,255,.2); text-underline-offset: 3px; transition: color .2s; }
.vl-legal a:hover { color: var(--em-2); }

@media (prefers-reduced-motion: reduce) {
  .vl *, .vl *::before, .vl *::after { animation: none !important; transition: none !important; }
  .vl-in, .vl-clip { opacity: 1 !important; }
}
`;

const FEATURES = [
  { icon: ScanFace, title: 'Hook', note: 'Primer segundo' },
  { icon: LineChart, title: 'Retención', note: 'Dónde se van' },
  { icon: Lightbulb, title: 'Ideas', note: 'Qué grabar' },
];

export default function Login() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const { lang, changeLanguage } = useAutoTranslate();
  const wide = useIsWide();

  // En el celular, si cierra el navegador de Google sin entrar, el botón vuelve a estar disponible.
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle;
    Browser.addListener('browserFinished', () => setLoading(false)).then((h) => { handle = h; });
    return () => { handle?.remove(); };
  }, []);

  const toggleLanguage = () => changeLanguage(lang === 'es' ? 'en' : 'es');

  const handleGoogleLogin = async () => {
    try {
      setLoading(true);
      setError(null);
      const isNative = Capacitor.isNativePlatform();
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: isNative ? 'redxax://login-callback' : window.location.origin,
          skipBrowserRedirect: isNative,
        },
      });
      if (error) throw error;
      if (isNative && data?.url) await Browser.open({ url: data.url });
    } catch (err) {
      console.error('Error al iniciar sesión:', err);
      setError('No pudimos abrir el inicio de sesión con Google. Intentá de nuevo.');
      setLoading(false);
    }
  };

  const loop = [...CLIPS, ...CLIPS];
  const colA = [...CLIPS.slice(0, 4), ...CLIPS.slice(0, 4)];
  const colB = [...CLIPS.slice(4), ...CLIPS.slice(4)];
  const colC = [CLIPS[2], CLIPS[3], CLIPS[6], CLIPS[0], CLIPS[2], CLIPS[3], CLIPS[6], CLIPS[0]];

  return (
    <div
      className="vl min-h-screen relative overflow-x-hidden select-none"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <style>{CSS}</style>

      <div className="vl-amb" aria-hidden="true">
        <div className="b b1" />
        <div className="b b2" />
        <div className="grid" />
        <div className="grain" />
      </div>

      <div className="relative z-10 min-h-screen flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        {/* Columna de contenido */}
        <div className="flex flex-col min-h-screen lg:min-h-0 lg:h-screen">
          <header className="flex items-center justify-between px-5 pt-5 lg:absolute lg:inset-x-0 lg:top-0 lg:z-20 lg:px-12 lg:pt-10">
            <div className="vl-brand vl-in" style={{ '--d': '.05s' }}>
              <img src={logo} alt="" />
              <span>VIRAX</span>
            </div>
            <button
              onClick={toggleLanguage}
              aria-label="Cambiar idioma"
              className="vl-lang vl-in notranslate"
              style={{ '--d': '.1s' }}
            >
              <Globe size={14} className="text-emerald-400" />
              <span className="vl-mono">{lang === 'es' ? 'ES' : 'EN'}</span>
            </button>
          </header>

          {!wide && (
            <section aria-hidden="true" className="vl-strip mt-2">
              <div className="vl-track">
                {loop.map((clip, i) => <ClipCard key={`${clip.id}-${i}`} clip={clip} index={i} />)}
              </div>
            </section>
          )}

          <main className="flex-1 flex flex-col justify-end lg:justify-center px-6 pb-7 lg:px-12 lg:pb-0">
            <div className="w-full max-w-[420px] mx-auto lg:mx-0 space-y-6">
              <div className="space-y-4">
                <span className="vl-eyebrow vl-mono vl-in" style={{ '--d': '.35s' }}>
                  <i /> Análisis viral con IA
                </span>
                <h1 className="vl-h1 vl-in" style={{ '--d': '.45s' }}>
                  Sabé si tu video <span className="g">va a explotar</span>
                  <span className="m">. Antes de subirlo.</span>
                </h1>
                <p className="vl-sub vl-in" style={{ '--d': '.55s' }}>
                  Subí tu video y recibí un puntaje y los cambios exactos para que la gente lo mire hasta el final.
                </p>
              </div>

              <div className="vl-feats vl-in" style={{ '--d': '.65s' }}>
                {FEATURES.map((f) => (
                  <div key={f.title}>
                    <f.icon size={16} strokeWidth={2} />
                    <div className="flex flex-col gap-0.5">
                      <b>{f.title}</b>
                      <small className="vl-mono">{f.note}</small>
                    </div>
                  </div>
                ))}
              </div>

              {error && (
                <div role="alert" className="vl-err vl-in">
                  <AlertCircle size={16} className="shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="space-y-4 vl-in" style={{ '--d': '.75s' }}>
                <button onClick={handleGoogleLogin} disabled={loading} className="vl-cta" aria-busy={loading}>
                  <span>
                    {loading ? (
                      <>
                        <span className="vl-spin" aria-hidden="true" />
                        Abriendo Google…
                      </>
                    ) : (
                      <>
                        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                        </svg>
                        Continuar con Google
                        <ArrowRight size={18} className="arr" />
                      </>
                    )}
                  </span>
                </button>

                <div className="vl-legal text-center lg:text-left space-y-1.5">
                  <p className="flex items-center justify-center lg:justify-start gap-1.5">
                    <ShieldCheck size={14} className="text-emerald-500" />
                    Nunca vemos ni guardamos tu contraseña de Google.
                  </p>
                  <p>
                    Al continuar, aceptás nuestra{' '}
                    <a href="https://redxax.vercel.app/privacy" target="_blank" rel="noopener noreferrer">
                      Política de Privacidad
                    </a>
                    .
                  </p>
                </div>
              </div>
            </div>
          </main>

          <footer className="hidden lg:flex items-center justify-between px-12 pb-8 vl-legal vl-mono vl-in" style={{ '--d': '.9s' }}>
            <span>© {new Date().getFullYear()} VIRAX</span>
            <span>TikTok · Reels · Shorts</span>
          </footer>
        </div>

        {/* Muro de videos (escritorio) */}
        {wide && (
          <aside aria-hidden="true" className="relative overflow-hidden">
            <div className="vl-wall">
              {[colA, colB, colC].map((col, c) => (
                <div key={c} className={`vl-col ${c === 1 ? 'r' : c === 2 ? 's' : ''}`}>
                  {col.map((clip, i) => <ClipCard key={`${clip.id}-${i}`} clip={clip} index={i + c * 3} />)}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
