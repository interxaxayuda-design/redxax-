import {
  AlertCircle, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Building2, Check, Copy, Gem, Mic,
  RotateCcw, ShoppingBag, Sparkles, Square, SquarePen, UtensilsCrossed,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { runIdeaPipeline } from './ideaPipeline.js';
import { REVIEW_CONFIG } from './prompts.js';

const PLATFORMS = [
  { id: 'tiktok', label: 'TikTok' },
  { id: 'reels', label: 'Reels' },
  { id: 'shorts', label: 'Shorts' },
];

const SUGGESTIONS = [
  { label: 'Vender un producto', hint: 'Skincare, ropa, accesorios…', text: 'Quiero vender un producto de skincare con un video corto' },
  { label: 'Mostrar una propiedad', hint: 'Recorridos y ventas inmobiliarias', text: 'Tengo una inmobiliaria y no sé cómo mostrar una propiedad' },
  { label: 'Promocionar un restaurante', hint: 'Sin que parezca un anuncio', text: 'Idea para promocionar mi restaurante sin parecer anuncio' },
];

// Máximo de caracteres del pensamiento visible en la burbuja (lo más viejo se descarta).
const MAX_THINKING_VISIBLE = 600;
const MAX_HISTORY_TURNS = 6;
const SESSION_TOKEN_LIMIT = 80000;

const step = (i) => ({ '--i': i });

// ── Lógica ───────────────────────────────────────────────────
const pick = (o, keys) => {
  for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k];
  return undefined;
};

const parseMaybeJson = (v) => {
  if (typeof v !== 'string') return v;
  const t = v.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch { /* no era JSON puro */ }
  const a = t.indexOf('{');
  const b = t.lastIndexOf('}');
  if (a !== -1 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* sigue como texto */ } }
  return v;
};

const WRAPPERS = ['plan', 'resultado', 'result', 'respuesta', 'response', 'data', 'output', 'content'];

const unwrapPlan = (raw, depth = 0) => {
  let p = parseMaybeJson(raw);
  if (Array.isArray(p)) p = p.find((x) => x && typeof x === 'object') ?? p.find((x) => typeof x === 'string');
  if (typeof p === 'string') return p.trim() ? { tipo: 'pregunta', mensaje: p.trim() } : null;
  if (!p || typeof p !== 'object') return null;
  const known = p.idea_principal || p.ejecucion || p.mensaje || p.pregunta;
  if (!known && depth < 3) {
    for (const k of WRAPPERS) {
      if (p[k] != null) {
        const inner = unwrapPlan(p[k], depth + 1);
        if (inner) return inner;
      }
    }
  }
  return p;
};

const normalizePlan = (raw) => {
  const base = unwrapPlan(raw);
  if (!base) return null;
  const plan = { ...base };

  plan.tipo_hook = plan.tipo_hook ?? plan.tipoHook;

  const ej = plan.ejecucion ?? plan.momentos;
  if (Array.isArray(ej)) {
    plan.ejecucion = ej
      .filter(Boolean)
      .map((e) =>
        typeof e === 'string'
          ? { descripcion: e }
          : {
              ...e,
              momento: pick(e, ['momento', 'tiempo']),
              descripcion: pick(e, ['descripcion', 'descripción', 'accion', 'acción']),
            })
      .filter((e) => e.descripcion || e.dice || e.texto);
  }

  if (typeof plan.veredicto === 'string') plan.veredicto = { razon: plan.veredicto };
  if (plan.veredicto && typeof plan.veredicto === 'object') {
    plan.veredicto = {
      ...plan.veredicto,
      razon: pick(plan.veredicto, ['razon', 'razón', 'motivo', 'justificacion', 'justificación']),
    };
  }

  if (!Array.isArray(plan.preguntas)) plan.preguntas = [];
  if (!Array.isArray(plan.alternativas)) plan.alternativas = [];
  if (!Array.isArray(plan.supuestos)) plan.supuestos = [];
  const hasPlanBody = Boolean(plan.idea_principal) || plan.ejecucion?.length > 0;
  if (plan.tipo === 'pregunta' || !hasPlanBody) {
    plan.tipo = 'pregunta';
    plan.mensaje = plan.mensaje ?? pick(plan, ['pregunta', 'pregunta_seguimiento']);
  } else if (!plan.tipo) {
    plan.tipo = 'plan';
  }
  return plan;
};

const isRenderable = (p) => Boolean(p && (p.mensaje || p.idea_principal || p.ejecucion?.length));

const planToText = (p) => {
  if (!p) return '';
  if (p.tipo === 'pregunta') {
    const qs = (p.preguntas ?? []).map((q) => `- ${q.pregunta}${q.opciones?.length ? ` (${q.opciones.join(' / ')})` : ''}`);
    return [p.mensaje ?? '', ...qs].filter(Boolean).join('\n');
  }
  const L = [];
  if (p.titulo) L.push(p.titulo, '');
  if (p.idea_principal) L.push('IDEA', p.idea_principal, '');
  if (p.hook && (p.hook.visual || p.hook.frase || p.hook.texto_en_pantalla)) {
    L.push('PRIMER SEGUNDO');
    if (p.hook.visual) L.push(`Se ve: ${p.hook.visual}`);
    if (p.hook.frase) L.push(`Se dice: "${p.hook.frase}"`);
    if (p.hook.texto_en_pantalla) L.push(`Texto en pantalla: ${p.hook.texto_en_pantalla}`);
    L.push('');
  }
  if (p.ejecucion?.length) {
    L.push('GUION');
    p.ejecucion.forEach((e, i) => {
      L.push(`${i + 1}. [${e.momento ?? ''}] ${e.descripcion ?? ''}`);
      if (e.dice) L.push(`   Dice: "${e.dice}"`);
      if (e.texto) L.push(`   Texto: ${e.texto}`);
    });
    L.push('');
  }
  const pub = p.publicacion;
  if (pub && (pub.caption || pub.comentario_fijado || pub.comentarios || pub.parte_2)) {
    L.push('PUBLICACIÓN');
    if (pub.caption) L.push(`Caption: ${pub.caption}`);
    if (pub.comentario_fijado) L.push(`Comentario fijado: ${pub.comentario_fijado}`);
    if (pub.comentarios) L.push(`Comentarios: ${pub.comentarios}`);
    if (pub.parte_2) L.push(`Parte 2: ${pub.parte_2}`);
    L.push('');
  }
  if (p.veredicto) {
    L.push(`Potencial ${p.veredicto.nivel ?? ''}${p.veredicto.razon ? `: ${p.veredicto.razon}` : ''}`.trim(), '');
  }
  if (p.supuestos?.length) {
    L.push('COMPLETAR ANTES DE GRABAR');
    p.supuestos.forEach((x) => L.push(`- ${x}`));
  }
  return L.join('\n').trim();
};

// Resumen corto de cada mensaje para el historial que viaja al modelo.
const historyText = (m) => {
  if (m.role !== 'bot') return m.text;
  if (m.plan?.tipo === 'plan') {
    const p = m.plan;
    return `(Idea entregada: "${p.titulo ?? 'sin título'}" — ${p.idea_principal ?? ''}${p.hook?.frase ? ` Hook: "${p.hook.frase}"` : ''})`;
  }
  return m.plan ? planToText(m.plan) : m.text;
};

const friendlyError = (err) => {
  const msg = err?.message || '';
  if (err instanceof ReferenceError || err instanceof TypeError || err instanceof SyntaxError) {
    return 'Algo falló de nuestro lado. Inténtalo de nuevo.';
  }
  if (/non-2xx|Edge Function|402|RESOURCE_EXHAUSTED/i.test(msg)) {
    return 'El servicio está con mucha demanda. Inténtalo de nuevo en unos minutos.';
  }
  return msg || 'Se cortó la conexión. Inténtalo de nuevo.';
};

// ── Dictado por voz ──────────────────────────────────────────
const SpeechRecognitionAPI =
  typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);

const applyVoiceCommands = (text) =>
  text
    .replace(/\s*\babre interrogaci[oó]n\s*/gi, ' ¿')
    .replace(/\s*\bcierra interrogaci[oó]n\b\s*/gi, '? ')
    .replace(/\s*\babre exclamaci[oó]n\s*/gi, ' ¡')
    .replace(/\s*\bcierra exclamaci[oó]n\b\s*/gi, '! ')
    .replace(/\s*\bpunto y coma\b\s*/gi, '; ')
    .replace(/\s*\bdos puntos\b\s*/gi, ': ')
    .replace(/\s*\bpuntos suspensivos\b\s*/gi, '... ')
    .replace(/\s*\b(?:nueva l[ií]nea|punto y aparte)\b\s*/gi, '.\n')
    .replace(/\s*\bpunto\b\s*/gi, '. ')
    .replace(/\s*\bcoma\b\s*/gi, ', ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/(^|[.!?]\s+|\n)([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase());

function useDictation(onText) {
  const recRef = useRef(null);
  const onTextRef = useRef(onText);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');

  useEffect(() => { onTextRef.current = onText; }, [onText]);

  const start = (baseText = '') => {
    if (!SpeechRecognitionAPI || recRef.current) return;
    const rec = new SpeechRecognitionAPI();
    rec.lang = 'es-AR';
    rec.continuous = true;
    rec.interimResults = true;
    const base = baseText ? baseText.replace(/\s*$/, ' ') : '';

    rec.onresult = (e) => {
      const parts = [];
      for (let i = 0; i < e.results.length; i++) {
        const t = e.results[i][0].transcript.trim();
        if (!t) continue;
        const prev = parts[parts.length - 1];
        if (prev && t.toLowerCase().startsWith(prev.toLowerCase())) parts[parts.length - 1] = t;
        else parts.push(t);
      }
      onTextRef.current(base + applyVoiceCommands(parts.join(' ')));
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setVoiceError('Permite el acceso al micrófono para dictar.');
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        setVoiceError('No se pudo usar el micrófono.');
      }
    };
    rec.onend = () => { recRef.current = null; setListening(false); };

    setVoiceError('');
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { recRef.current = null; }
  };

  const stop = () => recRef.current?.stop();
  useEffect(() => () => recRef.current?.abort(), []);

  return { supported: Boolean(SpeechRecognitionAPI), listening, voiceError, start, stop };
}

// ── Estilos ──────────────────────────────────────────────────
// Mismo lenguaje visual que App.jsx (fondo ambiental, vidrio, esmeralda, Geist).
// Todo va con prefijo "vx-" y dentro de .vx para no chocar con el CSS ni con Tailwind del resto de la app.
const CSS = `
.vx{--bg:#020203;--card:rgba(255,255,255,.03);--card-2:rgba(255,255,255,.055);--ink:#f4f4f5;--mut:#a1a1aa;--dim:#71717a;--faint:#52525b;
--line:rgba(255,255,255,.07);--line-2:rgba(255,255,255,.12);--ok:#34d399;--em:#10b981;--warn:#fbbf24;--bad:#f87171;--ease:cubic-bezier(.22,1,.36,1);
position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;height:100dvh;
background:var(--bg);color:var(--ink);line-height:1.6;overflow:hidden;
font-family:'Geist','Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;letter-spacing:-.011em;
-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
.vx *,.vx *::before,.vx *::after{box-sizing:border-box}
.vx button{font:inherit;color:inherit;cursor:pointer}
.vx-mono{font-family:'Geist Mono',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;letter-spacing:.02em}
.vx-num{font-variant-numeric:tabular-nums}

/* Fondo */
.vx-amb{position:absolute;inset:0;pointer-events:none;z-index:0;overflow:hidden}
.vx-amb i{position:absolute;border-radius:50%;filter:blur(80px);will-change:transform}
.vx-amb i:nth-child(1){width:60vmax;height:60vmax;left:-22vmax;top:-34vmax;background:radial-gradient(circle,rgba(16,185,129,.18),transparent 62%);animation:vx-drift 30s var(--ease) infinite alternate}
.vx-amb i:nth-child(2){width:46vmax;height:46vmax;right:-20vmax;bottom:-18vmax;background:radial-gradient(circle,rgba(168,85,247,.10),transparent 62%);animation:vx-drift 36s var(--ease) infinite alternate-reverse}
.vx-amb b{position:absolute;inset:0;background-image:radial-gradient(rgba(255,255,255,.09) 1px,transparent 1px);background-size:22px 22px;
-webkit-mask-image:radial-gradient(ellipse 70% 45% at 50% 0%,#000 15%,transparent 70%);mask-image:radial-gradient(ellipse 70% 45% at 50% 0%,#000 15%,transparent 70%)}
@keyframes vx-drift{to{transform:translate3d(7vw,6vh,0) scale(1.06)}}

/* Encabezado flotante */
.vx-hd{position:relative;z-index:3;padding:max(env(safe-area-inset-top,0px),10px) 10px 0}
.vx-bar{max-width:860px;margin:0 auto;height:56px;display:flex;align-items:center;gap:6px;padding:0 8px;border-radius:999px;
background:rgba(10,10,13,.62);border:1px solid var(--line);box-shadow:inset 0 1px 0 rgba(255,255,255,.05),0 20px 50px -20px rgba(0,0,0,.9);
-webkit-backdrop-filter:blur(28px) saturate(160%);backdrop-filter:blur(28px) saturate(160%)}
.vx-ib{flex:none;width:40px;height:40px;border:0;background:none;border-radius:50%;display:grid;place-items:center;color:var(--mut);transition:background .2s,color .2s,transform .2s var(--ease)}
.vx-ib:hover{background:rgba(255,255,255,.07);color:var(--ink)}
.vx-ib:active{transform:scale(.94)}
.vx-tabs{position:relative;display:flex;min-width:0;flex:1;max-width:300px;margin:0 auto;background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:999px;padding:3px}
.vx-tabs .ind{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px)/3);border-radius:999px;
background:linear-gradient(180deg,rgba(52,211,153,.22),rgba(16,185,129,.10));border:1px solid rgba(52,211,153,.35);box-shadow:0 0 18px -4px rgba(52,211,153,.45),inset 0 1px 0 rgba(255,255,255,.08);
transition:transform .45s var(--ease)}
.vx-tabs button{position:relative;z-index:1;flex:1;border:0;background:none;border-radius:999px;height:34px;font-size:13px;font-weight:500;color:var(--dim);transition:color .3s}
.vx-tabs button[aria-selected="true"]{color:#d1fae5}
.vx-right{display:flex;align-items:center;gap:6px}
.vx-gems{display:flex;align-items:center;gap:6px;height:36px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:600;
background:rgba(16,185,129,.08);border:1px solid rgba(52,211,153,.2);color:#d1fae5}

/* Lista */
.vx-list{position:relative;z-index:1;flex:1;overflow-y:auto;padding:28px 16px 24px}
.vx-list::-webkit-scrollbar{width:6px}.vx-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,.1);border-radius:10px}
.vx-col{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:30px;min-height:100%}
.vx-in{animation:vx-in .8s var(--ease) both;animation-delay:calc(min(var(--i,0),12)*80ms)}
@keyframes vx-in{from{opacity:0;transform:translateY(14px);filter:blur(8px)}to{opacity:1;transform:none;filter:blur(0)}}

/* Estado vacío */
.vx-empty{margin:auto;text-align:center;padding:16px 0 8px;width:100%}
.vx-logo{position:relative;width:76px;height:76px;margin:0 auto 26px}
.vx-logo::before{content:'';position:absolute;inset:-18px;border-radius:50%;background:rgba(52,211,153,.22);filter:blur(28px)}
.vx-logo div{position:relative;width:100%;height:100%;border-radius:26px;display:grid;place-items:center;font-size:28px;font-weight:700;
background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.02));border:1px solid rgba(255,255,255,.1);box-shadow:inset 0 1px 0 rgba(255,255,255,.15)}
.vx-logo img{width:44px;height:44px;object-fit:contain}
.vx-eye{display:inline-flex;align-items:center;gap:8px;height:28px;padding:0 12px 0 6px;border-radius:999px;border:1px solid var(--line-2);background:rgba(255,255,255,.03);font-size:12px;color:var(--mut);margin-bottom:18px}
.vx-eye span{height:18px;padding:0 8px;border-radius:999px;display:grid;place-items:center;background:rgba(251,191,36,.14);color:#fcd34d;font-size:9.5px;text-transform:uppercase;letter-spacing:.14em}
.vx-h2{font-size:clamp(28px,6vw,44px);margin:0;letter-spacing:-.045em;line-height:1.05;font-weight:600}
.vx-h2 .g{background:linear-gradient(180deg,#fff 30%,rgba(255,255,255,.55));-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.vx-h2 .e{background:linear-gradient(180deg,#a7f3d0,#34d399 45%,#059669);-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.vx-empty>p{color:var(--dim);margin:14px auto 0;max-width:400px;font-size:15.5px;line-height:1.55}
.vx-sug{list-style:none;margin:34px auto 0;padding:0;display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:left}
@media (max-width:640px){.vx-sug{grid-template-columns:1fr;max-width:440px}}
.vx-sug button{position:relative;display:flex;flex-direction:column;gap:14px;width:100%;height:100%;padding:16px;border-radius:22px;overflow:hidden;isolation:isolate;
background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.012));border:1px solid var(--line);box-shadow:inset 0 1px 0 rgba(255,255,255,.05);
transition:border-color .3s,transform .3s var(--ease)}
.vx-sug button::after{content:'';position:absolute;inset:0;z-index:-1;border-radius:inherit;opacity:0;transition:opacity .5s var(--ease);
background:radial-gradient(300px circle at var(--mx,50%) var(--my,0%),rgba(52,211,153,.12),transparent 50%)}
.vx-sug button:hover{border-color:var(--line-2)}
.vx-sug button:hover::after{opacity:1}
.vx-sug button:active{transform:scale(.985)}
@media (max-width:640px){.vx-sug button{flex-direction:row;align-items:center}}
.vx-sug .ic{width:38px;height:38px;flex:none;border-radius:13px;display:grid;place-items:center;background:rgba(52,211,153,.1);border:1px solid rgba(52,211,153,.2);color:#6ee7b7}
.vx-sug .tx{flex:1;min-width:0}
.vx-sug b{display:block;font-size:14px;font-weight:600;color:var(--ink)}
.vx-sug span{display:block;font-size:12.5px;color:var(--dim);margin-top:2px;line-height:1.4}
.vx-sug .ar{position:absolute;top:14px;right:14px;color:var(--faint);transition:color .3s,transform .3s var(--ease)}
.vx-sug button:hover .ar{color:#6ee7b7;transform:translate(2px,-2px)}
@media (max-width:640px){.vx-sug .ar{position:static}}

/* Mensajes */
.vx-u{align-self:flex-end;max-width:82%;padding:11px 17px;border-radius:22px 22px 6px 22px;white-space:pre-wrap;font-size:15.5px;line-height:1.55;
background:linear-gradient(180deg,rgba(16,185,129,.16),rgba(16,185,129,.08));border:1px solid rgba(52,211,153,.18);color:#ecfdf5}
.vx-b{display:flex;gap:12px;align-items:flex-start}
.vx-av{flex:none;margin-top:2px;width:30px;height:30px;border-radius:10px;border:1px solid var(--line-2);background:rgba(255,255,255,.04);display:grid;place-items:center;font-size:12px;font-weight:600;color:var(--mut);overflow:hidden}
.vx-av img{width:19px;height:19px;object-fit:contain}
.vx-bc{min-width:0;flex:1;font-size:15.5px;color:#d4d4d8}
.vx-err{display:flex;gap:10px;align-items:flex-start;margin:2px 0 0;padding:12px 14px;border-radius:16px;background:rgba(248,113,113,.07);border:1px solid rgba(248,113,113,.2);color:#fecaca;font-size:14.5px}
.vx-txt{margin:3px 0 0;white-space:pre-wrap;line-height:1.7}

/* Pensando */
.vx-dots{display:flex;gap:10px;align-items:center;padding-top:6px}
.vx-dots i{width:3px;border-radius:2px;background:var(--ok);animation:vx-bar 1.1s ease-in-out infinite}
.vx-dots i:nth-child(1){height:6px}.vx-dots i:nth-child(2){height:11px;animation-delay:.15s}.vx-dots i:nth-child(3){height:6px;animation-delay:.3s}
.vx-dots .w{display:flex;align-items:center;gap:3px;height:14px}
@keyframes vx-bar{0%,100%{transform:scaleY(.4);opacity:.4}50%{transform:scaleY(1);opacity:1}}
.vx-shim{font-size:12.5px;background:linear-gradient(90deg,#52525b 0%,#a1a1aa 40%,#e4e4e7 50%,#a1a1aa 60%,#52525b 100%);background-size:200% auto;
-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:vx-shim 2.6s linear infinite}
@keyframes vx-shim{0%{background-position:200% center}100%{background-position:-200% center}}
.vx-think{margin-top:4px;padding:2px 0 2px 14px;border-left:2px solid rgba(52,211,153,.35)}
.vx-think header{display:flex;align-items:center;gap:8px;margin-bottom:6px}
.vx-think p{margin:0;color:var(--dim);font-size:13px;line-height:1.65;white-space:pre-wrap;
-webkit-mask-image:linear-gradient(180deg,transparent,#000 28px);mask-image:linear-gradient(180deg,transparent,#000 28px)}

/* Plan */
.vx-plan{display:flex;flex-direction:column;gap:12px;font-size:15px}
.vx-plan h3{font-size:22px;line-height:1.25;margin:2px 0 4px;letter-spacing:-.03em;font-weight:600;color:#fff}
.vx-card{position:relative;border-radius:20px;overflow:hidden;
background:linear-gradient(180deg,rgba(255,255,255,.045),rgba(255,255,255,.012));border:1px solid var(--line);box-shadow:inset 0 1px 0 rgba(255,255,255,.05)}
.vx-ch{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line)}
.vx-lbl{font-size:10.5px;text-transform:uppercase;letter-spacing:.16em;color:var(--dim)}
.vx-chip{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 10px;border-radius:999px;font-size:11.5px;font-weight:500;
background:rgba(168,85,247,.1);border:1px solid rgba(168,85,247,.22);color:#e9d5ff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:60%}
.vx-pad{padding:14px 16px 16px;color:#e4e4e7;line-height:1.7}
.vx-ver{padding:16px}
.vx-ver::before{content:'';position:absolute;inset:0;pointer-events:none;background:radial-gradient(120% 140% at 0% 0%,var(--lv),transparent 55%);opacity:.14}
.vx-vt{position:relative;display:flex;justify-content:space-between;align-items:center;gap:12px}
.vx-vt .l{display:flex;align-items:center;gap:10px;font-weight:600;font-size:15px}
.vx-vt .d{width:8px;height:8px;border-radius:50%;background:var(--lv);box-shadow:0 0 12px var(--lv)}
.vx-bars{display:flex;gap:4px}.vx-bars i{width:22px;height:5px;border-radius:3px;background:rgba(255,255,255,.08);transition:background .4s}
.vx-ver p{position:relative;margin:10px 0 0;color:var(--mut);font-size:14px;line-height:1.6}
.vx-tl{padding:6px 16px 10px}
.vx-mo{position:relative;display:flex;gap:14px;padding:12px 0}
.vx-mo .rail{flex:none;position:relative;width:26px;display:flex;justify-content:center}
.vx-mo .rail::before{content:'';position:absolute;top:30px;bottom:-14px;left:50%;width:1px;background:linear-gradient(180deg,rgba(52,211,153,.35),rgba(255,255,255,.06))}
.vx-mo:last-child .rail::before{display:none}
.vx-mo .dot{width:26px;height:26px;border-radius:9px;display:grid;place-items:center;font-size:11px;font-weight:600;
background:rgba(52,211,153,.1);border:1px solid rgba(52,211,153,.28);color:#6ee7b7}
.vx-mo .body{flex:1;min-width:0;padding-top:2px}
.vx-mo .t{display:inline-block;font-size:10.5px;color:var(--dim);margin-bottom:3px}
.vx-mo p{margin:0;color:#e4e4e7;line-height:1.65}
.vx-an{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:var(--line)}
@media (max-width:560px){.vx-an{grid-template-columns:1fr}}
.vx-an div{padding:14px 16px;background:#0a0a0c}
.vx-an small{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--dim);margin-bottom:4px}
.vx-an small i{width:6px;height:6px;border-radius:50%;background:var(--c,var(--ok))}
.vx-an p{margin:0;font-size:14px;color:#d4d4d8;line-height:1.6}
.vx-fq{margin:4px 0 0;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.025);border:1px dashed var(--line-2);color:var(--mut);font-size:14.5px}
.vx-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:2px}
.vx-cp{display:inline-flex;align-items:center;gap:7px;height:34px;border:1px solid var(--line);background:rgba(255,255,255,.03);border-radius:999px;padding:0 14px;font-size:12.5px;font-weight:500;color:var(--mut);transition:all .2s}
.vx-cp:hover{background:rgba(255,255,255,.07);border-color:var(--line-2);color:var(--ink)}
.vx-cp.ok{color:#6ee7b7;border-color:rgba(52,211,153,.3)}

/* Hook, guion y publicación */
.vx-hk .q{margin:0 0 10px;font-size:19px;line-height:1.35;font-weight:600;letter-spacing:-.02em;color:#fff}
.ts{display:flex;align-items:baseline;gap:8px;margin:6px 0 0;font-size:13.5px;color:#e4e4e7}
.ts span{flex:none;font-size:9.5px;letter-spacing:.14em;padding:2px 6px;border-radius:6px;background:rgba(251,191,36,.12);color:#fcd34d}
.vx-hk .vi{margin:10px 0 0;font-size:13.5px;color:var(--mut);line-height:1.6}
.vx-mo .say{margin:6px 0 0;padding-left:10px;border-left:2px solid rgba(168,85,247,.4);color:#e9d5ff;font-style:italic}
.vx-pub .row{position:relative;padding:13px 16px}.vx-pub .row+.row{border-top:1px solid var(--line)}
.vx-pub small{display:block;font-size:11.5px;color:var(--dim);margin-bottom:4px}
.vx-pub p{margin:0;font-size:14px;color:#e4e4e7;line-height:1.6;white-space:pre-wrap}
.vx-pub .vx-cp{margin-top:10px;height:30px;font-size:12px}
.vx-sup{padding:12px 14px;border-radius:16px;background:rgba(251,191,36,.05);border:1px dashed rgba(251,191,36,.3)}
.vx-sup small{font-size:10px;letter-spacing:.14em;color:#fcd34d}
.vx-sup ul{margin:6px 0 0;padding-left:18px;font-size:13.5px;color:#e4e4e7;line-height:1.6}
.vx-alts{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.vx-alts>small{font-size:10px;letter-spacing:.14em;color:var(--dim)}
.vx-alts .alt{display:flex;align-items:center;gap:12px;padding:12px 12px 12px 16px;border-radius:18px;background:rgba(255,255,255,.025);border:1px solid var(--line)}
.vx-alts .tx{flex:1;min-width:0}
.vx-alts b{display:block;font-size:14px;font-weight:600;color:#fff}
.vx-alts .tx span{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:12.5px;color:var(--dim);margin-top:2px;line-height:1.45}
.vx-alts button{flex:none;display:inline-flex;align-items:center;gap:6px;height:34px;padding:0 14px;border-radius:999px;border:1px solid rgba(52,211,153,.3);background:rgba(16,185,129,.08);color:#a7f3d0;font-size:12.5px;font-weight:600;transition:all .2s}
.vx-alts button:hover:not(:disabled){background:#34d399;color:#022c22;border-color:#34d399}
.vx-alts button:disabled{opacity:.4;cursor:default}

/* Preguntas */
.vx-q{display:flex;flex-direction:column;gap:16px}
.vx-q .vx-txt{margin:3px 0 0}
.vx-qi>p{display:flex;gap:10px;margin:0 0 10px;font-size:15px;font-weight:500;color:#fff;line-height:1.45}
.vx-qi>p span{flex:none;width:20px;height:20px;border-radius:7px;display:grid;place-items:center;font-size:10.5px;margin-top:1px;background:rgba(52,211,153,.12);color:#6ee7b7}
.vx-opts{display:flex;flex-wrap:wrap;gap:8px;padding-left:30px}
.vx-opts button{display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:999px;font-size:13.5px;font-weight:500;color:var(--mut);
background:rgba(255,255,255,.03);border:1px solid var(--line-2);transition:all .2s var(--ease)}
.vx-opts button:hover:not(:disabled){border-color:rgba(255,255,255,.22);color:var(--ink)}
.vx-opts button[aria-pressed="true"]{background:rgba(16,185,129,.14);border-color:rgba(52,211,153,.55);color:#d1fae5;box-shadow:0 0 0 3px rgba(16,185,129,.08)}
.vx-opts button:disabled{cursor:default}
.vx-qa{display:flex;flex-wrap:wrap;gap:8px;padding-left:30px}
.vx-qsend{display:inline-flex;align-items:center;gap:6px;height:38px;padding:0 16px;border:0;border-radius:999px;font-size:13.5px;font-weight:600;color:#022c22;
background:linear-gradient(180deg,#4ade9f,#10b981);box-shadow:inset 0 1px 0 rgba(255,255,255,.45)}
.vx-qsend:disabled{background:rgba(255,255,255,.06);color:var(--faint);box-shadow:none;cursor:default}
.vx-qskip{height:38px;padding:0 14px;border:0;border-radius:999px;background:none;color:var(--dim);font-size:13px}
.vx-qskip:hover{color:var(--ink);background:rgba(255,255,255,.05)}
.vx-qhint{margin:-6px 0 0;padding-left:30px;font-size:12px;color:var(--faint)}

/* Compositor */
.vx-dock{position:relative;z-index:2;padding:0 12px;padding-bottom:max(12px,env(safe-area-inset-bottom,0px))}
.vx-dock::before{content:'';position:absolute;left:0;right:0;bottom:100%;height:36px;pointer-events:none;background:linear-gradient(180deg,transparent,var(--bg))}
.vx-box{max-width:760px;margin:0 auto;display:flex;align-items:flex-end;gap:6px;padding:7px 7px 7px 20px;border-radius:28px;
background:rgba(16,16,19,.78);border:1px solid var(--line-2);box-shadow:inset 0 1px 0 rgba(255,255,255,.05),0 20px 50px -20px rgba(0,0,0,.9);
-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px);transition:border-color .25s,box-shadow .25s}
.vx-box:focus-within{border-color:rgba(52,211,153,.45);box-shadow:0 0 0 4px rgba(16,185,129,.09),inset 0 1px 0 rgba(255,255,255,.05),0 20px 50px -20px rgba(0,0,0,.9)}
.vx-box textarea{flex:1;resize:none;border:0;background:none;outline:0;color:var(--ink);font:inherit;font-size:16px;line-height:1.45;padding:10px 0;max-height:160px}
.vx-box textarea::placeholder{color:var(--faint)}
.vx-mic{flex:none;width:42px;height:42px;border-radius:50%;border:0;background:none;display:grid;place-items:center;color:var(--dim);transition:background .2s,color .2s}
.vx-mic:hover{color:var(--ink);background:rgba(255,255,255,.06)}.vx-mic:disabled{opacity:.3;cursor:default}
.vx-mic.on{background:rgba(248,113,113,.16);color:var(--bad);box-shadow:0 0 0 0 rgba(248,113,113,.4);animation:vx-ring 1.6s infinite}
@keyframes vx-ring{0%{box-shadow:0 0 0 0 rgba(248,113,113,.45)}100%{box-shadow:0 0 0 12px rgba(248,113,113,0)}}
.vx-send{flex:none;width:42px;height:42px;border-radius:50%;border:0;display:grid;place-items:center;color:#022c22;
background:linear-gradient(180deg,#4ade9f,#10b981);box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 8px 22px -8px rgba(16,185,129,.8);transition:transform .2s var(--ease),opacity .2s}
.vx-send:active:not(:disabled){transform:scale(.92)}
.vx-send:disabled{background:rgba(255,255,255,.06);color:var(--faint);box-shadow:none;cursor:default}
.vx-note{max-width:760px;margin:10px auto 0;display:flex;justify-content:center;align-items:center;gap:14px;font-size:11.5px;color:var(--dim);flex-wrap:wrap}
.vx-note .it{display:inline-flex;align-items:center;gap:6px}
.vx-meter{width:46px;height:3px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden}
.vx-meter i{display:block;height:100%;border-radius:3px;background:var(--ok);transition:width .6s var(--ease)}
.vx-limit{max-width:760px;margin:0 auto;padding:18px 20px;border-radius:24px;text-align:center;font-size:14px;color:var(--mut);
background:rgba(16,16,19,.78);border:1px solid var(--line-2)}
.vx-limit p{margin:0 0 14px}
.vx-limit button{display:inline-flex;align-items:center;gap:8px;height:42px;border:0;border-radius:999px;padding:0 20px;font-size:13.5px;font-weight:600;color:#022c22;
background:linear-gradient(180deg,#4ade9f,#10b981);box-shadow:inset 0 1px 0 rgba(255,255,255,.45)}
.vx-vmsg{color:var(--bad);font-size:12px;margin:0 0 8px;padding:0 12px;text-align:center}

/* Intro */
.vx-modal{position:fixed;inset:0;z-index:160;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.7);
-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);animation:vx-fade .3s ease both;
font-family:'Geist','Inter',ui-sans-serif,system-ui,sans-serif;letter-spacing:-.011em;color:#f4f4f5}
@media (min-width:640px){.vx-modal{align-items:center;padding:16px}}
.vx-sheet{width:100%;max-width:420px;padding:26px 24px max(24px,env(safe-area-inset-bottom,0px));border-radius:30px 30px 0 0;
background:linear-gradient(180deg,#0e0e11,#08080a);border:1px solid rgba(255,255,255,.08);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 -30px 80px -20px rgba(0,0,0,.9);
animation:vx-up .55s cubic-bezier(.22,1,.36,1) both}
@media (min-width:640px){.vx-sheet{border-radius:30px;padding:30px}}
@keyframes vx-fade{from{opacity:0}to{opacity:1}}
@keyframes vx-up{from{opacity:0;transform:translateY(40px) scale(.98)}to{opacity:1;transform:none}}

@media (prefers-reduced-motion:reduce){.vx *,.vx *::before,.vx *::after,.vx-modal,.vx-sheet{animation:none!important;transition:none!important}}
`;

// Spotlight de las tarjetas de sugerencia
const trackSpot = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
};

const SUGGESTION_ICONS = [ShoppingBag, Building2, UtensilsCrossed];

// ── Piezas de interfaz ───────────────────────────────────────
const Avatar = ({ logo }) => (
  <div className="vx-av vx-in">{logo ? <img src={logo} alt="VIRAX" /> : 'V'}</div>
);

function CopyBtn({ text, label }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setOk(true);
      setTimeout(() => setOk(false), 1800);
    } catch { /* sin permiso de portapapeles */ }
  };
  return (
    <button className={`vx-cp ${ok ? 'ok' : ''}`} onClick={copy}>
      {ok ? <Check size={14} /> : <Copy size={14} />}
      {ok ? 'Copiado' : label}
    </button>
  );
}

// Pensamiento real de Gemini en streaming + la etapa en la que va el pipeline.
function Thinking({ text, logo, stage }) {
  const visible = text.length > MAX_THINKING_VISIBLE ? '…' + text.slice(-MAX_THINKING_VISIBLE) : text;
  const label = stage ? `${stage}…` : 'Pensando…';
  return (
    <div className="vx-b">
      <Avatar logo={logo} />
      <div className="vx-bc">
        {visible ? (
          <div className="vx-think vx-in">
            <header>
              <span className="vx-dots"><span className="w"><i /><i /><i /></span></span>
              <span className="vx-shim">{label}</span>
            </header>
            <p>{visible}</p>
          </div>
        ) : (
          <div className="vx-dots"><span className="w"><i /><i /><i /></span><span className="vx-shim">{label}</span></div>
        )}
      </div>
    </div>
  );
}

// Preguntas con opciones tocables. Solo la última tarjeta acepta respuestas.
function QuestionCard({ plan, active, onAnswer, onSkip }) {
  const [sel, setSel] = useState({});
  const qs = plan.preguntas ?? [];
  const elegidas = qs.map((q, i) => (sel[i] ? `${q.etiqueta || q.pregunta}: ${sel[i]}` : null)).filter(Boolean);

  return (
    <div className="vx-q vx-in">
      {plan.mensaje && <p className="vx-txt">{plan.mensaje}</p>}
      {qs.map((q, i) => (
        <div className="vx-qi" key={i}>
          <p><span className="vx-mono">{i + 1}</span>{q.pregunta}</p>
          {q.opciones?.length > 0 && (
            <div className="vx-opts">
              {q.opciones.map((o, j) => (
                <button
                  key={`${j}-${o}`}
                  type="button"
                  aria-pressed={sel[i] === o}
                  disabled={!active}
                  onClick={() => setSel((s) => ({ ...s, [i]: s[i] === o ? undefined : o }))}
                >
                  {sel[i] === o && <Check size={13} strokeWidth={3} />}{o}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}
      {active && (
        <>
          <div className="vx-qa">
            <button className="vx-qsend" disabled={!elegidas.length} onClick={() => onAnswer(elegidas.join('. '))}>
              Responder <ArrowUp size={15} strokeWidth={2.5} />
            </button>
            <button className="vx-qskip" onClick={onSkip}>Saltar y darme una idea</button>
          </div>
          <p className="vx-qhint">O respondé con tus palabras abajo: cuanto más concreto, mejor la idea.</p>
        </>
      )}
    </div>
  );
}

const LEVELS = {
  bajo:  { n: 1, color: 'var(--bad)' },
  medio: { n: 2, color: 'var(--warn)' },
  alto:  { n: 3, color: 'var(--ok)' },
};

function PlanCard({ plan, canAct, onDevelop }) {
  const { veredicto, idea_principal, ejecucion, analisis, hook, publicacion: pub } = plan;
  const level = LEVELS[String(veredicto?.nivel ?? '').toLowerCase()] ?? LEVELS.medio;
  const chip = plan.mecanismo || plan.tipo_hook;
  const hasHook = hook && (hook.visual || hook.frase || hook.texto_en_pantalla);
  const hasPub = pub && (pub.caption || pub.comentario_fijado || pub.comentarios || pub.parte_2);
  const rows = [
    ['Por qué frena el scroll', analisis?.por_que_detiene_scroll, 'var(--ok)'],
    ['Por qué alguien deslizaría', analisis?.por_que_alguien_haria_scroll, 'var(--bad)'],
    ['Momento más fuerte', analisis?.momento_mas_fuerte, 'var(--ok)'],
    ['Momento más débil', analisis?.momento_mas_debil, 'var(--warn)'],
    ['Lo que escribirían al mandarlo', plan.mensaje_al_compartir ? `"${plan.mensaje_al_compartir}"` : '', '#c084fc'],
    ['Riesgo', plan.riesgo, 'var(--bad)'],
  ].filter((r) => r[1]);
  let k = 1;
  const nx = () => step(k++);

  return (
    <div className="vx-plan">
      {plan.titulo && <h3 className="vx-in" style={nx()}>{plan.titulo}</h3>}

      {idea_principal && (
        <div className="vx-card vx-in" style={nx()}>
          <div className="vx-ch">
            <span className="vx-lbl vx-mono">Idea</span>
            {chip && <span className="vx-chip"><Sparkles size={11} /> {chip}</span>}
          </div>
          <div className="vx-pad">{idea_principal}</div>
        </div>
      )}

      {hasHook && (
        <div className="vx-card vx-hk vx-in" style={nx()}>
          <div className="vx-ch"><span className="vx-lbl vx-mono">Primer segundo</span></div>
          <div className="vx-pad">
            {hook.frase && <p className="q">"{hook.frase}"</p>}
            {hook.texto_en_pantalla && <p className="ts"><span className="vx-mono">TEXTO</span>{hook.texto_en_pantalla}</p>}
            {hook.visual && <p className="vi">{hook.visual}</p>}
          </div>
        </div>
      )}

      {ejecucion?.length > 0 && (
        <div className="vx-card vx-in" style={nx()}>
          <div className="vx-ch">
            <span className="vx-lbl vx-mono">Guion</span>
            <span className="vx-lbl vx-mono">{ejecucion.length} {ejecucion.length === 1 ? 'momento' : 'momentos'}</span>
          </div>
          <div className="vx-tl">
            {ejecucion.map((e, i) => (
              <div className="vx-mo" key={i}>
                <div className="rail"><span className="dot vx-mono">{i + 1}</span></div>
                <div className="body">
                  {e.momento && <span className="t vx-mono">{e.momento}</span>}
                  {e.descripcion && <p>{e.descripcion}</p>}
                  {e.dice && <p className="say">"{e.dice}"</p>}
                  {e.texto && <p className="ts"><span className="vx-mono">TEXTO</span>{e.texto}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {hasPub && (
        <div className="vx-card vx-pub vx-in" style={nx()}>
          <div className="vx-ch"><span className="vx-lbl vx-mono">Publicación</span></div>
          {pub.caption && (
            <div className="row">
              <small>Caption</small>
              <p>{pub.caption}</p>
              <CopyBtn label="Copiar" text={pub.caption} />
            </div>
          )}
          {pub.comentario_fijado && (
            <div className="row">
              <small>Comentario fijado</small>
              <p>{pub.comentario_fijado}</p>
              <CopyBtn label="Copiar" text={pub.comentario_fijado} />
            </div>
          )}
          {pub.comentarios && <div className="row"><small>Cómo usar los comentarios</small><p>{pub.comentarios}</p></div>}
          {pub.parte_2 && <div className="row"><small>Parte 2</small><p>{pub.parte_2}</p></div>}
        </div>
      )}

      {veredicto && (
        <div className="vx-card vx-ver vx-in" style={{ ...nx(), '--lv': level.color }}>
          <div className="vx-vt">
            <span className="l">
              <span className="d" />
              <span style={{ color: level.color }}>{veredicto.nivel ? `Potencial ${veredicto.nivel}` : 'Potencial'}</span>
            </span>
            <span className="vx-bars" aria-hidden="true">
              {[1, 2, 3].map((n) => <i key={n} style={n <= level.n ? { background: level.color } : undefined} />)}
            </span>
          </div>
          {veredicto.razon && <p>{veredicto.razon}</p>}
        </div>
      )}

      {rows.length > 0 && (
        <div className="vx-card vx-in" style={nx()}>
          <div className="vx-ch"><span className="vx-lbl vx-mono">Análisis</span></div>
          <div className="vx-an">
            {rows.map(([label, text, c]) => (
              <div key={label}><small><i style={{ '--c': c }} />{label}</small><p>{text}</p></div>
            ))}
          </div>
        </div>
      )}

      {plan.supuestos?.length > 0 && (
        <div className="vx-sup vx-in" style={nx()}>
          <small className="vx-mono">COMPLETÁ ANTES DE GRABAR</small>
          <ul>{plan.supuestos.map((x, j) => <li key={j}>{x}</li>)}</ul>
        </div>
      )}

      {plan.pregunta_seguimiento && <p className="vx-fq vx-in" style={nx()}>{plan.pregunta_seguimiento}</p>}

      <div className="vx-acts vx-in" style={nx()}>
        <CopyBtn label="Copiar plan" text={planToText(plan)} />
        {hook?.frase && <CopyBtn label="Copiar hook" text={hook.frase} />}
      </div>

      {plan.alternativas?.length > 0 && (
        <div className="vx-alts vx-in" style={nx()}>
          <small className="vx-mono">OTRAS IDEAS PARA LO MISMO</small>
          {plan.alternativas.map((alt, i) => (
            <div className="alt" key={i}>
              <div className="tx">
                <b>{alt.titulo}</b>
                {alt.concepto?.primer_segundo && <span>{alt.concepto.primer_segundo}</span>}
              </div>
              <button disabled={!canAct} onClick={() => onDevelop?.(alt)}>
                Desarrollar <ArrowRight size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Cartel de introducción ───────────────────────────────────
const INTRO_KEY = 'virax_ideas_intro_seen';
const readIntroSeen  = () => { try { return localStorage.getItem(INTRO_KEY) === '1'; } catch { return false; } };
const writeIntroSeen = () => { try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* storage bloqueado */ } };

function IdeasIntroModal({ onClose }) {
  return createPortal(
    <div className="vx-modal" role="dialog" aria-modal="true" aria-labelledby="ideas-intro-title">
      <div className="vx-sheet">
        <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-2xl border border-yellow-400/25 bg-yellow-400/10">
          <Sparkles className="h-5 w-5 text-yellow-300" />
        </div>
        <h2 id="ideas-intro-title" className="mb-2 text-[24px] font-semibold leading-tight tracking-[-0.03em] text-white">
          Convierte tu idea en un video
        </h2>
        <p className="text-[14.5px] leading-relaxed text-zinc-400">
          Cuéntale a VIRAX qué quieres grabar: elige el tipo de hook que mejor funciona y te arma la idea y la ejecución.
        </p>
        <button
          onClick={onClose}
          className="mt-7 flex h-[50px] w-full items-center justify-center gap-2 rounded-full text-[14.5px] font-semibold text-emerald-950 transition-transform active:scale-[0.98]"
          style={{
            background: 'linear-gradient(180deg,#4ade9f,#10b981)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,.45), 0 0 0 1px rgba(16,185,129,.6), 0 12px 32px -12px rgba(16,185,129,.7)',
          }}
        >
          Entendido <ArrowRight size={16} />
        </button>
      </div>
    </div>,
    document.body
  );
}

// ── Pantalla principal ───────────────────────────────────────
export default function ChatScreen({
  supabase,
  userIcon,
  onBack,
  onBeforeSend,
  onSendError = null, // opcional: se llama si el envío falla (p. ej. para devolver las gemas)
  businessContext = null,
  gems = null,
  messageCost = 25,
}) {
  const [messages,     setMessages]     = useState([]);
  const [input,        setInput]        = useState('');
  const [loading,      setLoading]      = useState(false);
  const [platform,     setPlatform]     = useState('tiktok');
  const [tokensUsed,   setTokensUsed]   = useState(0);
  const [showIntro,    setShowIntro]    = useState(() => !readIntroSeen());
  const [thinkingText, setThinkingText] = useState('');
  const [stage,        setStage]        = useState('');

  const limitReached = tokensUsed >= SESSION_TOKEN_LIMIT;
  // Último mensaje "vivo": un error al final no bloquea las preguntas de arriba (se pueden reintentar).
  const lastLive = messages.findLastIndex((m) => !m.isError);
  const tokenPct     = Math.min(100, Math.round((tokensUsed / SESSION_TOKEN_LIMIT) * 100));
  const listRef      = useRef(null);
  const taRef        = useRef(null);
  const sendingRef   = useRef(false); // evita doble envío antes de que React actualice `loading`
  const chatIdRef    = useRef(0);     // identifica la conversación: las respuestas viejas se descartan
  const abortRef     = useRef(null);  // cancela la llamada en curso al reiniciar o desmontar
  const dictation    = useDictation(setInput);
  const isEmpty      = messages.length === 0 && !loading;
  const platformIdx  = Math.max(0, PLATFORMS.findIndex((p) => p.id === platform));

  const dismissIntro = () => { writeIntroSeen(); setShowIntro(false); };

  const resetChat = () => {
    abortRef.current?.abort();
    chatIdRef.current += 1;
    sendingRef.current = false;
    dictation.stop();
    setMessages([]);
    setTokensUsed(0);
    setInput('');
    setThinkingText('');
    setStage('');
    setLoading(false);
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [messages, loading, thinkingText]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  }, [input]);

  // override: { text, concepto } para responder con chips o desarrollar una alternativa
  // sin tocar lo que el usuario esté escribiendo en el cuadro.
  const send = async (override = null) => {
    const fromBox = !override;
    const content = (override?.text ?? input).trim();
    if (!content || loading || limitReached || sendingRef.current) return;
    sendingRef.current = true;
    dictation.stop();

    if (onBeforeSend) {
      let ok = false;
      try { ok = await onBeforeSend(); } catch (e) { console.error('onBeforeSend error:', e); }
      if (!ok) { sendingRef.current = false; return; }
    }

    const myChat = chatIdRef.current;
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const prevMessages = messages;
    const next = [...prevMessages, { role: 'user', text: content }];
    setMessages(next);
    if (fromBox) setInput('');
    setThinkingText('');
    setStage('');
    setLoading(true);

    try {
      const history = prevMessages
        .filter((m) => !m.isError)
        .slice(-MAX_HISTORY_TURNS)
        .map((m) => ({ role: m.role, text: historyText(m) }));

      const lastPlan = [...prevMessages].reverse().find((m) => m.plan?.tipo === 'plan')?.plan ?? null;
      // Materia prima juntada hasta ahora (de un plan o de una ronda de preguntas)
      const contextoPrevio = [...prevMessages].reverse().find((m) => m.plan?.contexto)?.plan.contexto ?? null;

      // Rondas de preguntas sobre TODO el chat (el historial recortado las perdía)
      const questionsAsked = prevMessages.filter((m) => m.plan?.preguntas?.length > 0).length;
      const ideasPrevias = prevMessages.filter((m) => m.plan?.tipo === 'plan').map((m) => m.plan.titulo).filter(Boolean);

      const out = await runIdeaPipeline({
        supabase,
        model:           REVIEW_CONFIG.coach.model,
        idea:            content,
        history,
        platform,
        lastPlan,
        businessContext,
        trendContext:    null,
        questionsAsked,
        ideasPrevias,
        contextoPrevio,
        concepto:        override?.concepto ?? null,
        signal:          ctrl.signal,
        onStage: (t) => {
          if (chatIdRef.current === myChat) { setStage(t); setThinkingText(''); }
        },
        onThinking: (chunk) => {
          if (chatIdRef.current === myChat) setThinkingText((prev) => prev + chunk);
        },
      });

      if (chatIdRef.current !== myChat) return; // el chat se reinició mientras esperaba

      const rawPlan = out?.plan ?? out?.resultado ?? out?.result ?? out?.data ?? out?.response ?? out?.respuesta ?? out?.text;
      setTokensUsed((t) => t + (Number(out?.tokens) || 0));
      try { if (out?.trace) console.table(out.trace); } catch { /* trace opcional */ }

      const parsed = normalizePlan(rawPlan);
      if (!isRenderable(parsed)) {
        console.error('Formato inesperado. Salida cruda del pipeline:', out);
        throw new Error('La IA devolvió un formato inesperado. Inténtalo de nuevo.');
      }

      setThinkingText('');
      setStage('');
      setMessages([...next, { role: 'bot', plan: parsed, text: parsed.mensaje ?? '' }]);
    } catch (err) {
      if (err?.name === 'AbortError' || chatIdRef.current !== myChat) return;
      console.error('ChatScreen error:', err);
      if (err.tokens) setTokensUsed((t) => t + err.tokens);
      setThinkingText('');
      setStage('');
      if (fromBox) setInput(content); // el texto vuelve al cuadro; el mensaje fallido sale de la lista para no duplicarse
      try { onSendError?.(err); } catch (e) { console.error('onSendError error:', e); }
      setMessages([
        ...prevMessages,
        { role: 'bot', text: fromBox ? `${friendlyError(err)} Tu mensaje quedó en el cuadro para reenviarlo.` : `${friendlyError(err)} Tocá de nuevo para reintentar.`, isError: true },
      ]);
    } finally {
      if (chatIdRef.current === myChat) {
        sendingRef.current = false;
        setLoading(false);
      }
    }
  };

  const answerQuestions = (text) => send({ text });
  const skipQuestions = () => send({ text: 'Saltá las preguntas y dame la idea con lo que hay. Marcá lo que tengas que suponer.' });
  const developAlt = (alt) => send({ text: `Quiero desarrollar esta: "${alt.titulo}"`, concepto: alt.concepto });

  const pickSuggestion = (text) => {
    setInput(text);
    taRef.current?.focus();
  };

  return (
    <div className="vx">
      <style>{CSS}</style>
      {showIntro && <IdeasIntroModal onClose={dismissIntro} />}

      <div className="vx-amb" aria-hidden="true"><i /><i /><b /></div>

      {/* Encabezado */}
      <header className="vx-hd">
        <div className="vx-bar">
          <button className="vx-ib" onClick={onBack} aria-label="Volver"><ArrowLeft size={19} /></button>
          <div className="vx-tabs" role="tablist" aria-label="Plataforma">
            <span className="ind" style={{ transform: `translateX(${platformIdx * 100}%)` }} aria-hidden="true" />
            {PLATFORMS.map((p) => (
              <button key={p.id} role="tab" aria-selected={platform === p.id} onClick={() => setPlatform(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <div className="vx-right">
            {gems != null && (
              <div className="vx-gems vx-num">
                <Gem size={13} fill="currentColor" style={{ color: 'var(--ok)' }} />
                {gems}
              </div>
            )}
            <button className="vx-ib" onClick={resetChat} aria-label="Nuevo chat" title="Nuevo chat">
              <SquarePen size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Mensajes */}
      <div className="vx-list" ref={listRef}>
        <div className="vx-col">
          {isEmpty && (
            <div className="vx-empty">
              <div className="vx-logo vx-in">
                <div>{userIcon ? <img src={userIcon} alt="VIRAX" /> : 'V'}</div>
              </div>
              <div className="vx-eye vx-in" style={step(1)}>
                <span className="vx-mono">Nuevo</span> Laboratorio de ideas
              </div>
              <h2 className="vx-h2 vx-in" style={step(2)}>
                <span className="g">¿Qué querés </span><span className="e">grabar</span><span className="g"> hoy?</span>
              </h2>
              <p className="vx-in" style={step(3)}>Contame tu idea: VIRAX elige el tipo de hook y te arma el plan.</p>
              <ul className="vx-sug">
                {SUGGESTIONS.map((s, i) => {
                  const Icon = SUGGESTION_ICONS[i] ?? Sparkles;
                  return (
                    <li key={s.label} className="vx-in" style={step(4 + i)}>
                      <button onClick={() => pickSuggestion(s.text)} onPointerMove={trackSpot}>
                        <span className="ic"><Icon size={18} /></span>
                        <span className="tx">
                          <b>{s.label}</b>
                          <span>{s.hint}</span>
                        </span>
                        <ArrowUpRight size={16} className="ar" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {messages.map((m, i) => {
            if (m.role === 'user') return <div key={i} className="vx-u vx-in">{m.text}</div>;
            const isPlan = Boolean(m.plan?.idea_principal || m.plan?.ejecucion?.length);
            const isQuestion = m.plan?.preguntas?.length > 0;
            const isLast = i === lastLive;
            const canAct = !loading && !limitReached;
            return (
              <div key={i} className="vx-b">
                <Avatar logo={userIcon} />
                <div className="vx-bc">
                  {isPlan ? (
                    <PlanCard plan={m.plan} canAct={canAct} onDevelop={developAlt} />
                  ) : isQuestion ? (
                    <QuestionCard plan={m.plan} active={isLast && canAct} onAnswer={answerQuestions} onSkip={skipQuestions} />
                  ) : m.isError ? (
                    <div className="vx-err vx-in"><AlertCircle size={17} style={{ flex: 'none', marginTop: 2 }} /><span>{m.text}</span></div>
                  ) : (
                    <p className="vx-txt vx-in">{m.text}</p>
                  )}
                </div>
              </div>
            );
          })}

          {loading && <Thinking text={thinkingText} logo={userIcon} stage={stage} />}
        </div>
      </div>

      {/* Cuadro de escritura */}
      <div className="vx-dock">
        {dictation.voiceError && <p className="vx-vmsg">{dictation.voiceError}</p>}

        {limitReached ? (
          <div className="vx-limit">
            <p>Esta conversación llegó a su límite. Empieza una nueva para seguir.</p>
            <button onClick={resetChat}><RotateCcw size={14} /> Nueva conversación</button>
          </div>
        ) : (
          <>
            <div className="vx-box">
              <textarea
                ref={taRef}
                rows={1}
                value={input}
                onChange={(e) => {
                  if (dictation.listening) dictation.stop(); // si escribe a mano, se frena el dictado
                  setInput(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder={dictation.listening ? 'Escuchando…' : 'Escribí tu idea'}
              />
              {dictation.supported && (
                <button
                  type="button"
                  className={`vx-mic ${dictation.listening ? 'on' : ''}`}
                  onClick={() => (dictation.listening ? dictation.stop() : dictation.start(input))}
                  disabled={loading}
                  aria-label={dictation.listening ? 'Detener dictado' : 'Dictar por voz'}
                >
                  {dictation.listening ? <Square size={15} fill="currentColor" /> : <Mic size={19} />}
                </button>
              )}
              <button className="vx-send" onClick={() => send()} disabled={loading || !input.trim()} aria-label="Enviar">
                <ArrowUp size={19} strokeWidth={2.5} />
              </button>
            </div>

            <div className="vx-note">
              {isEmpty && <span className="it">VIRAX elige por vos el tipo de hook y arma el plan.</span>}
              <span className="it vx-num"><Gem size={11} fill="currentColor" style={{ color: 'var(--ok)' }} /> {messageCost} por mensaje</span>
              <span className="it vx-num" style={tokenPct >= 85 ? { color: 'var(--bad)' } : undefined}>
                <span className="vx-meter"><i style={{ width: `${tokenPct}%`, background: tokenPct >= 85 ? 'var(--bad)' : undefined }} /></span>
                Sesión {tokenPct}%
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
