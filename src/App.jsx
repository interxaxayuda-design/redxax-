import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { Clipboard } from '@capacitor/clipboard';

import { Capacitor } from '@capacitor/core';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  BrainCircuit,
  Check,
  Copy,
  FileText,
  Film,
  Gem,
  Lock,
  LogOut,
  MessageSquare,
  Plus,
  RotateCcw,
  Sparkles,
  Target,
  Upload,
  X
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import ChatScreen from './ChatScreen';
import Login from './Login';
import PrivacyPolicy from './PrivacyPolicy';
import { buyWithPlay, initBilling } from './billing';
import logo from './logo.png';
import {
  REVIEW_CONFIG,
  buildChatContextBlock,
  buildChatSystemPrompt,
  buildDesarrolloAnalysisPrompt,
  buildFinalReviewPrompt,
  buildHookAnalysisPrompt,
  buildNicheSuggestionPrompt,
} from './prompts.js';
import { supabase } from './supabaseClient';
import { compressVideoIfNeeded } from './videoCompression';
import wordmark from './virax_wordmark.png';





const PAYPAL_CLIENT_ID = import.meta.env.VITE_PAYPAL_CLIENT_ID;

const PLATFORMS = [
  { id: 'tiktok',   label: 'TikTok',               emoji: '🎵' }, 
  { id: 'reels',    label: 'Instagram Reels',        emoji: '📸' },
  { id: 'shorts',   label: 'YouTube Shorts',         emoji: '▶️' }, 
  { id: 'all',      label: 'Todas las plataformas',  emoji: '🌐' },
];

const FOLLOWER_RANGES = [
  { id: 'new',   label: 'Cuenta nueva',    range: '0 – 1K',      emoji: '🌱' },
  { id: 'small', label: 'Cuenta pequeña',  range: '1K – 10K',    emoji: '📈' },
  { id: 'mid',   label: 'Cuenta media',    range: '10K – 100K',  emoji: '🔥' },
  { id: 'large', label: 'Cuenta grande',   range: '100K – 500K', emoji: '⚡' }, //const researchResponse = await fetch(`${SUPABASE_URL}/functions/v1/gemini-proxy`, {
  { id: 'mega',  label: 'Mega cuenta',     range: '500K+',       emoji: '👑' },
];

export function extractGeminiText(data) {
  if (data?.error) {
    throw new Error(`Edge Function error: ${data.error} — ${data.message ?? data.raw ?? ''}`);
  }
  if (!data?.candidates || data.candidates.length === 0) {
    const reason = data?.promptFeedback?.blockReason ?? 'Sin candidates en la respuesta';
    throw new Error(`Gemini no devolvió candidates: ${reason}`);
  }
  const raw = data.candidates[0]?.content?.parts?.[0]?.text;
  if (!raw) throw new Error('La respuesta de Gemini no contiene texto en parts[0]');
  return raw.replace(/```json|```/g, '').trim();
}

const GEM_PACKAGES = [
  { id: 'starter', productId: 'gems_500',  gems: 500,  price: 2, label: 'Starter', analyses: '5 análisis',  popular: false },
  { id: 'pro',     productId: 'gems_1000', gems: 1000, price: 3, label: 'Pro',     analyses: '10 análisis', popular: true  },
  { id: 'elite',   productId: 'gems_6000', gems: 6000, price: 6, label: 'Elite',   analyses: '60 análisis', popular: false },
];

export const safeParseJSON = (rawText, context = '') => {
  const aggressiveClean = (str) => {
    let s = str.replace(/```json|```/g, '').trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('No se encontró objeto JSON');
    s = s.slice(start, end + 1);

    let result = '';
    let inString = false;
    let escape = false;

    for (let i = 0; i < s.length; i++) {
      const ch = s[i]; //const perceptionParaScoring = {
      if (escape) {
        if (['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u'].includes(ch)) {
          result += ch;
        } else {
          result += ch;
        }
        escape = false;
        continue;
      }
      if (ch === '\\' && inString) { result += ch; escape = true; continue; }
      if (ch === '"') {
        if (!inString) { inString = true; result += ch; }
        else {
          let j = i + 1;
          while (j < s.length && (s[j] === ' ' || s[j] === '\t' || s[j] === '\n' || s[j] === '\r')) j++;
          const next = s[j];
          if ([',', '}', ']', ':'].includes(next) || j >= s.length) {
            inString = false; result += ch;
          } else {
            result += "'";
          }
        }
        continue;
      }
      if (inString) {
        if (ch === '\n' || ch === '\r') { result += ' '; continue; }
        if (ch === '\t') { result += ' '; continue; }
      }
      result += ch;
    }
    return result;
  };

   
  try { return JSON.parse(aggressiveClean(rawText)); }
  catch (err1) { console.warn(`[${context}] Intento 1 falló:`, err1.message); }



  try {
    const nuclear = rawText.replace(/```json|```/g, '').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').trim();
    const start = nuclear.indexOf('{');
    const end = nuclear.lastIndexOf('}');
    if (start !== -1 && end !== -1) return JSON.parse(nuclear.slice(start, end + 1));
  } catch (err2) { console.warn(`[${context}] Intento 2 falló:`, err2.message); }

  // Intento 3: reparar JSON truncado — cerrar strings/arrays/objects abiertos
  try {
    let s = rawText.replace(/```json|```/g, '').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').trim();
    const start = s.indexOf('{');
    if (start !== -1) s = s.slice(start);

    // Remover coma trailing antes de cerrar
    s = s.replace(/,\s*([\]}])/g, '$1');

    // Contar llaves/corchetes para cerrar lo que falta
    let opens = 0, opensArr = 0, inStr = false, esc = false;
    for (const ch of s) {
      if (esc) { esc = false; continue; }
      if (ch === '\\' && inStr) { esc = true; continue; }
      if (ch === '"') { inStr = !inStr; continue; }
      if (inStr) continue;
      if (ch === '{') opens++;
      if (ch === '}') opens--;
      if (ch === '[') opensArr++;
      if (ch === ']') opensArr--;
    }
    // Cerrar lo que quedó abierto
    let closing = '';
    for (let i = 0; i < opensArr; i++) closing += ']';
    for (let i = 0; i < opens; i++) closing += '}';
    const repaired = s.trimEnd().replace(/,\s*$/, '') + closing;
    return JSON.parse(repaired);
  } catch (err3) { console.warn(`[${context}] Intento 3 (reparación) falló:`, err3.message); }

  throw new Error(`JSON malformado. Preview: "${rawText.slice(0, 80)}..."`);
};






const NivelBadge = ({ score, size = 'lg' }) => {
  const nivel = getNivel(score);
  const isExcelente = nivel.cls === 'excelente';
  const padding = size === 'lg' ? 'px-5 py-2 text-[13px]' : 'px-3 py-1.5 text-[11px]';
  return (
    <span className={`virax-badge vb-${nivel.cls} ${padding}`}>
      <span className="vb-shimmer" />
      {isExcelente && <>
        <span className="vb-spark" style={{ '--tx':'-8px','--ty':'-10px', top:'30%', left:'10%',  animation:'spark 2.1s 0.1s ease-in-out infinite' }} />
        <span className="vb-spark" style={{ '--tx':'10px','--ty':'-12px', top:'20%', right:'15%', animation:'spark 2.1s 0.6s ease-in-out infinite' }} />
        <span className="vb-spark" style={{ '--tx':'-6px','--ty':'8px',   bottom:'25%', left:'20%', animation:'spark 2.1s 1.1s ease-in-out infinite' }} />
        <span className="vb-spark" style={{ '--tx':'8px', '--ty':'10px',  bottom:'20%', right:'10%',animation:'spark 2.1s 0.3s ease-in-out infinite' }} />
      </>}
      {nivel.label}
    </span>
  );
};


const ShinyCard = ({ children, className = '', tilt }) => {
  const sheenX = (((tilt?.x ?? 0) + 1) / 2) * 100;
  const sheenY = (((tilt?.y ?? 0) + 1) / 2) * 100;

  return (
    <div className={`relative ${className}`}>
      {/* Borde con reflejo — sigue exactamente la forma de la tarjeta */}
      <div
        className="pointer-events-none absolute inset-0 z-10 transition-all duration-75"
        style={{
          borderRadius: 'inherit',
          padding: '1px',
          background: `radial-gradient(circle at ${sheenX}% ${sheenY}%, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0.08) 40%, transparent 70%)`,
          WebkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
          WebkitMaskComposite: 'xor',
          maskComposite: 'exclude',
        }}
      />
      {children}
    </div>
  );
};

function renderBotText(text, { compact = false } = {}) {
  if (!text) return null;
  return text.split('\n').map((line, lineIdx) => {
    // ── Subtítulo tipo "## Texto" ──
    const headerMatch = line.match(/^##\s+(.+)/);
    if (headerMatch) {
      return (
        <div
          key={lineIdx}
          className={`flex items-center gap-2.5 ${lineIdx > 0 ? (compact ? 'mt-5' : 'mt-9') : ''} mb-2`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)] shrink-0" />
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white">
            {headerMatch[1]}
          </p>
        </div>
      );
    }

    // ── Línea normal (con soporte de negrita) ──
    return (
      <p key={lineIdx} className={lineIdx > 0 ? 'mt-2.5' : ''}>
        {line.split(/(\*\*[^*]+\*\*)/).map((part, partIdx) =>
          part.startsWith('**') && part.endsWith('**')
            ? <strong key={partIdx} className="text-white font-semibold">{part.slice(2, -2)}</strong>
            : part
        )}
      </p>
    );
  });
}

const PHRASES = [
  'Analizando consulta',
  'Procesando solicitud',
  'Iniciando análisis',
  'Evaluando parámetros',
];

function TypingIndicator({ logo }) {
  const [displayed, setDisplayed] = useState('');
  const [phraseIdx, setPhraseIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const timerRef = useRef(null);

  useEffect(() => {
    const phrase = PHRASES[phraseIdx % PHRASES.length];
    if (charIdx < phrase.length) {
      timerRef.current = setTimeout(() => setCharIdx(i => i + 1), 55);
    } else {
      timerRef.current = setTimeout(() => {
        setCharIdx(0);
        setPhraseIdx(i => i + 1);
      }, 900);
    }
    setDisplayed(phrase.substring(0, charIdx));
    return () => clearTimeout(timerRef.current);
  }, [charIdx, phraseIdx]);

  return (
    <div className="flex items-start gap-3 vr-rise">
      <div className="w-7 h-7 rounded-full bg-white/[0.04] border border-white/[0.08] grid place-items-center shrink-0 overflow-hidden">
        <img src={logo} alt="VIRAX" className="w-[18px] h-[18px] object-contain" />
      </div>
      <div className="flex items-center gap-3 h-7">
        <div className="flex items-end gap-[3px] h-4">
          {[
            { h: 5,  delay: '0s'    },
            { h: 9,  delay: '0.15s' },
            { h: 14, delay: '0.3s'  },
            { h: 9,  delay: '0.45s' },
            { h: 5,  delay: '0.6s'  },
          ].map(({ h, delay }, i) => (
            <span key={i} className="virax-bar" style={{ height: h, animationDelay: delay }} />
          ))}
        </div>
        <span className="vr-mono text-[10px] tracking-[0.14em] uppercase text-zinc-500">
          {displayed}
          <span className="virax-cursor" />
        </span>
      </div>
    </div>
  );
}

function CopyButton({ text, withLabel = true }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <button
      onClick={handleCopy}
      aria-label="Copiar"
      className="self-start inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] transition-colors duration-200"
    >
      {copied ? (
        <>
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          {withLabel && <span className="text-emerald-400">Copiado</span>}
        </>
      ) : (
        <>
          <Copy className="w-3.5 h-3.5" />
          {withLabel && <span>Copiar</span>}
        </>
      )}
    </button>
  );
}

const SUPPORT_EMAIL = 'helpmevirax@gmail.com';
const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=Ayuda%20con%20VIRAX`;

function SupportContact() {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await Clipboard.write({ string: SUPPORT_EMAIL });
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('No se pudo copiar:', err);
    }
  };

  return (
    <p className="text-center text-[11px] font-medium text-slate-500">
      ¿Un problema? ¡Contáctanos!:{' '}
      <span className="inline-flex items-center gap-1.5">
        <a
          href={SUPPORT_MAILTO}
          className="text-emerald-400 hover:text-emerald-300 underline underline-offset-2 transition-colors"
          onClick={async (e) => {
            if (Capacitor.isNativePlatform()) {
              e.preventDefault();
              await Browser.open({ url: SUPPORT_MAILTO });
            }
          }}
        >
          {SUPPORT_EMAIL}
        </a>
        <button
          type="button"
          onClick={handleCopy}
          aria-label="Copiar correo"
          className="inline-flex items-center justify-center rounded p-1 text-slate-400 hover:text-emerald-300 active:scale-95 transition-all"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </span>
    </p>
  );
}

// ─────────────────────────────────────────────────────────────
// Sistema visual: tokens, superficies, botones y movimiento.
// Todo con prefijo "vr-" para no chocar con Tailwind ni con ChatScreen.
// ─────────────────────────────────────────────────────────────
const THEME_CSS = `
@property --vr-ang { syntax: '<angle>'; initial-value: 0deg; inherits: false; }

.vr {
  --bg: #020203;
  --line: rgba(255,255,255,0.07);
  --line-2: rgba(255,255,255,0.12);
  --ink: #f4f4f5;
  --mut: #a1a1aa;
  --em: #10b981;
  --em-2: #34d399;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  font-family: 'Geist', 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  letter-spacing: -0.011em;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  -webkit-tap-highlight-color: transparent;
}
.vr-mono { font-family: 'Geist Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; letter-spacing: 0.02em; }
.vr-num  { font-variant-numeric: tabular-nums; }

/* ── Fondo ambiental ── */
.vr-ambient { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; }
.vr-blob { position: absolute; border-radius: 9999px; filter: blur(80px); will-change: transform; }
.vr-blob.a { width: 60vmax; height: 60vmax; left: -20vmax; top: -32vmax; background: radial-gradient(circle, rgba(16,185,129,0.20), transparent 62%); animation: vr-drift-a 28s var(--ease) infinite alternate; }
.vr-blob.b { width: 48vmax; height: 48vmax; right: -18vmax; top: 18vh;  background: radial-gradient(circle, rgba(168,85,247,0.11), transparent 62%); animation: vr-drift-b 34s var(--ease) infinite alternate; }
.vr-blob.c { width: 44vmax; height: 44vmax; left: 15vw; bottom: -32vmax; background: radial-gradient(circle, rgba(16,185,129,0.10), transparent 62%); animation: vr-drift-a 40s var(--ease) infinite alternate-reverse; }
.vr-dots {
  position: absolute; inset: 0;
  background-image: radial-gradient(rgba(255,255,255,0.10) 1px, transparent 1px);
  background-size: 22px 22px;
  -webkit-mask-image: radial-gradient(ellipse 75% 50% at 50% 0%, #000 20%, transparent 72%);
          mask-image: radial-gradient(ellipse 75% 50% at 50% 0%, #000 20%, transparent 72%);
}
.vr-grain {
  position: absolute; inset: 0; opacity: 0.045; mix-blend-mode: overlay;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>");
}
@keyframes vr-drift-a { to { transform: translate3d(8vw, 6vh, 0) scale(1.08); } }
@keyframes vr-drift-b { to { transform: translate3d(-6vw, 10vh, 0) scale(0.94); } }

/* ── Superficies ── */
.vr-card {
  position: relative;
  background: linear-gradient(180deg, rgba(255,255,255,0.045), rgba(255,255,255,0.012));
  border: 1px solid var(--line);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 40px 80px -40px rgba(0,0,0,0.9);
  -webkit-backdrop-filter: blur(24px) saturate(140%);
          backdrop-filter: blur(24px) saturate(140%);
}
.vr-bar {
  background: rgba(10,10,13,0.62);
  border: 1px solid var(--line);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.05), 0 20px 50px -20px rgba(0,0,0,0.9);
  -webkit-backdrop-filter: blur(28px) saturate(160%);
          backdrop-filter: blur(28px) saturate(160%);
}
.vr-sheet {
  background: linear-gradient(180deg, #0e0e11, #08080a);
  border: 1px solid var(--line);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.06), 0 -30px 80px -20px rgba(0,0,0,0.9);
}

/* Spotlight que sigue al puntero */
.vr-spot { overflow: hidden; isolation: isolate; }
.vr-spot::after {
  content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; z-index: -1;
  background: radial-gradient(420px circle at var(--mx, 50%) var(--my, 0%), rgba(52,211,153,0.10), transparent 45%);
  opacity: 0; transition: opacity .5s var(--ease);
}
.vr-spot:hover::after { opacity: 1; }
.vr-spot.gold::after { background: radial-gradient(380px circle at var(--mx, 50%) var(--my, 0%), rgba(251,191,36,0.10), transparent 45%); }

/* Dropzone con borde vivo */
.vr-drop::before {
  content: ''; position: absolute; inset: -1px; border-radius: inherit; padding: 1px; pointer-events: none;
  background: conic-gradient(from var(--vr-ang), transparent 0 62%, rgba(52,211,153,0.0) 66%, rgba(52,211,153,0.95) 82%, rgba(110,231,183,0.2) 90%, transparent 96%);
  -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite: xor; mask-composite: exclude;
  animation: vr-spin 5s linear infinite; opacity: .45; transition: opacity .5s var(--ease);
}
.vr-drop:hover::before, .vr-drop[data-drag='true']::before { opacity: 1; }
.vr-drop[data-drag='true'] { background: linear-gradient(180deg, rgba(16,185,129,0.10), rgba(16,185,129,0.02)); }
@keyframes vr-spin { to { --vr-ang: 360deg; } }

/* ── Botones ── */
.vr-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: 48px; padding: 0 22px; border-radius: 9999px;
  font-size: 14px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap;
  transition: transform .25s var(--ease), background .25s, box-shadow .25s, opacity .25s, color .25s;
}
.vr-btn:active:not(:disabled) { transform: scale(0.97); }
.vr-btn-primary {
  color: #022c22;
  background: linear-gradient(180deg, #4ade9f 0%, #10b981 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.45), inset 0 -1px 0 rgba(0,0,0,0.15), 0 0 0 1px rgba(16,185,129,0.6), 0 12px 32px -12px rgba(16,185,129,0.7);
}
.vr-btn-primary:hover:not(:disabled) { box-shadow: inset 0 1px 0 rgba(255,255,255,0.5), inset 0 -1px 0 rgba(0,0,0,0.15), 0 0 0 1px rgba(52,211,153,0.8), 0 16px 44px -10px rgba(16,185,129,0.85); }
.vr-btn-primary:disabled { opacity: .3; cursor: not-allowed; box-shadow: 0 0 0 1px rgba(16,185,129,0.4); }
.vr-btn-ghost { color: var(--mut); }
.vr-btn-ghost:hover { color: var(--ink); background: rgba(255,255,255,0.05); }
.vr-btn-soft { color: var(--ink); background: rgba(255,255,255,0.05); border: 1px solid var(--line); }
.vr-btn-soft:hover { background: rgba(255,255,255,0.09); border-color: var(--line-2); }
.vr-icon-btn {
  width: 36px; height: 36px; border-radius: 9999px; display: grid; place-items: center;
  color: var(--mut); transition: background .2s, color .2s, transform .2s var(--ease);
}
.vr-icon-btn:hover { background: rgba(255,255,255,0.07); color: var(--ink); }
.vr-icon-btn:active { transform: scale(0.94); }

/* ── Opciones seleccionables ── */
.vr-opt {
  position: relative; text-align: left; border-radius: 18px;
  border: 1px solid var(--line); background: rgba(255,255,255,0.02);
  transition: border-color .25s, background .25s, box-shadow .3s var(--ease), transform .25s var(--ease);
}
.vr-opt:hover { border-color: var(--line-2); background: rgba(255,255,255,0.04); }
.vr-opt:active { transform: scale(0.985); }
.vr-opt[aria-pressed='true'] {
  border-color: rgba(52,211,153,0.55);
  background: linear-gradient(180deg, rgba(16,185,129,0.13), rgba(16,185,129,0.03));
  box-shadow: 0 0 0 4px rgba(16,185,129,0.08), inset 0 1px 0 rgba(255,255,255,0.06);
}
.vr-check {
  width: 18px; height: 18px; border-radius: 9999px; display: grid; place-items: center; flex-shrink: 0;
  border: 1px solid rgba(255,255,255,0.14); color: transparent;
  transition: all .3s var(--ease);
}
.vr-opt[aria-pressed='true'] .vr-check { background: var(--em-2); border-color: var(--em-2); color: #022c22; box-shadow: 0 0 12px rgba(52,211,153,0.6); }

/* ── Campos ── */
.vr-field {
  background: rgba(255,255,255,0.03); border: 1px solid var(--line); border-radius: 18px;
  transition: border-color .25s, box-shadow .25s, background .25s;
}
.vr-field:focus-within { border-color: rgba(52,211,153,0.5); background: rgba(255,255,255,0.045); box-shadow: 0 0 0 4px rgba(16,185,129,0.10); }
.vr-field input, .vr-field textarea { background: transparent; outline: none; border: 0; color: var(--ink); width: 100%; }
.vr-field input::placeholder, .vr-field textarea::placeholder { color: #52525b; }

/* ── Texto ── */
.vr-eyebrow { font-family: 'Geist Mono', ui-monospace, monospace; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.16em; color: #71717a; }
.vr-grad-em {
  background: linear-gradient(180deg, #a7f3d0 0%, #34d399 45%, #059669 100%);
  -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
}
.vr-grad-ink {
  background: linear-gradient(180deg, #ffffff 30%, rgba(255,255,255,0.55) 100%);
  -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
}
.vr-gold-badge {
  background: linear-gradient(90deg, #b8860b, #ffd700, #fffacd, #ffd700, #b8860b);
  background-size: 200% auto; animation: shimmer-text 3s linear infinite; color: #1a1200;
}
.vr-status-shimmer {
  background: linear-gradient(90deg, #52525b 0%, #a1a1aa 40%, #e4e4e7 50%, #a1a1aa 60%, #52525b 100%);
  background-size: 200% auto; -webkit-background-clip: text; background-clip: text; -webkit-text-fill-color: transparent;
  animation: shimmer-text 3s linear infinite;
}

/* ── Movimiento ── */
@keyframes vr-rise { from { opacity: 0; transform: translateY(16px); filter: blur(10px); } to { opacity: 1; transform: none; filter: blur(0); } }
.vr-rise { animation: vr-rise .9s var(--ease) both; animation-delay: calc(var(--d, 0) * 90ms); }
@keyframes vr-fade { from { opacity: 0; } to { opacity: 1; } }
.vr-fade { animation: vr-fade .3s ease both; }
@keyframes vr-sheet-in { from { opacity: 0; transform: translateY(40px) scale(0.98); } to { opacity: 1; transform: none; } }
.vr-sheet-in { animation: vr-sheet-in .55s var(--ease) both; }
@keyframes vr-pop { from { opacity: 0; transform: translateY(-6px) scale(0.97); } to { opacity: 1; transform: none; } }
.vr-pop { animation: vr-pop .25s var(--ease) both; transform-origin: top right; }

/* Escáner del análisis */
.vr-scan {
  position: absolute; left: 0; right: 0; height: 35%;
  background: linear-gradient(180deg, transparent, rgba(52,211,153,0.18) 80%, rgba(110,231,183,0.95) 99%, transparent);
  animation: vr-scan 2.6s var(--ease) infinite;
}
@keyframes vr-scan { 0% { top: -35%; } 100% { top: 100%; } }
.vr-corner { position: absolute; width: 18px; height: 18px; border-color: rgba(110,231,183,0.9); }

/* Borde dorado animado (Elite) */
@keyframes shimmer-gold { 0% { background-position: -200% center; } 100% { background-position: 200% center; } }
.elite-shimmer-border {
  background: linear-gradient(90deg, #78350f 0%, #fbbf24 30%, #fef9c3 50%, #fbbf24 70%, #78350f 100%);
  background-size: 200% auto; animation: shimmer-gold 2.5s linear infinite; padding: 1px; border-radius: 22px;
}

/* Utilidades heredadas */
.custom-scrollbar::-webkit-scrollbar { width: 4px; }
.custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.1); border-radius: 10px; }
@keyframes shimmer-text { 0% { background-position: 200% center; } 100% { background-position: -200% center; } }
@keyframes virax-bar { 0%, 100% { transform: scaleY(0.35); opacity: 0.35; } 50% { transform: scaleY(1); opacity: 1; } }
@keyframes virax-cursor { 0%, 100% { opacity: 1; } 50% { opacity: 0; } }
.virax-bar { width: 2.5px; border-radius: 2px; background: rgba(52,211,153,0.6); animation: virax-bar 1.1s ease-in-out infinite; }
.virax-cursor { display: inline-block; width: 1.5px; height: 9px; background: rgba(110,231,183,0.7); vertical-align: middle; margin-left: 1px; animation: virax-cursor 0.9s step-end infinite; }

@media (prefers-reduced-motion: reduce) {
  .vr *, .vr *::before, .vr *::after { animation-duration: 0.001ms !important; animation-iteration-count: 1 !important; transition-duration: 0.001ms !important; }
}
`;

// Actualiza la posición del spotlight de una tarjeta .vr-spot
const trackSpotlight = (e) => {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - r.left}px`);
  el.style.setProperty('--my', `${e.clientY - r.top}px`);
};

function AmbientBackground() {
  return (
    <div className="vr-ambient" aria-hidden="true">
      <div className="vr-blob a" />
      <div className="vr-blob b" />
      <div className="vr-blob c" />
      <div className="vr-dots" />
      <div className="vr-grain" />
    </div>
  );
}

function Stepper({ current }) {
  const steps = ['Configurar', 'Nicho', 'Análisis'];
  return (
    <div className="flex items-center justify-center gap-1.5 sm:gap-2 mb-8">
      {steps.map((label, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <div key={label} className="flex items-center gap-1.5 sm:gap-2">
            <div
              className={`flex items-center gap-2 h-7 pl-1 pr-3 rounded-full border text-[12px] font-medium transition-colors
                ${active ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-200'
                  : done ? 'border-white/10 text-zinc-300'
                  : 'border-white/[0.06] text-zinc-600'}`}
            >
              <span
                className={`w-5 h-5 rounded-full grid place-items-center vr-mono text-[10px]
                  ${done ? 'bg-emerald-400 text-emerald-950' : active ? 'bg-emerald-400/20 text-emerald-300' : 'bg-white/[0.05]'}`}
              >
                {done ? <Check className="w-3 h-3" strokeWidth={3} /> : i + 1}
              </span>
              {label}
            </div>
            {i < steps.length - 1 && <span className={`w-4 sm:w-6 h-px ${done ? 'bg-emerald-400/40' : 'bg-white/10'}`} />}
          </div>
        );
      })}
    </div>
  );
}

function InlineRotatingWord({ words, interval = 2600 }) {
  const [index, setIndex] = useState(0);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    let outTimer;
    const cycle = setInterval(() => {
      setVisible(false);
      outTimer = setTimeout(() => {
        setIndex(i => (i + 1) % words.length);
        setVisible(true);
      }, 350);
    }, interval);
    return () => { clearInterval(cycle); clearTimeout(outTimer); };
  }, [interval, words.length]);

  const longest = words.reduce((a, b) => (b.length > a.length ? b : a), '');

  return (
    <span className="relative inline-block align-baseline whitespace-nowrap">
      <span className="invisible whitespace-nowrap">{longest}</span>
      <span
        className="absolute left-1/2 top-0 vr-grad-em whitespace-nowrap pb-[0.08em]"
        style={{
          transform: visible ? 'translateX(-50%) translateY(0px)' : 'translateX(-50%) translateY(-8px)',
          transition: 'opacity 0.35s ease, filter 0.35s ease, transform 0.45s cubic-bezier(0.22,1,0.36,1)',
          opacity: visible ? 1 : 0,
          filter: visible ? 'blur(0px)' : 'blur(8px)',
          willChange: 'opacity, filter, transform',
        }}
      >
        {words[index]}
      </span>
    </span>
  );
}

function GemToast({ notice, onClose }) {
  const [rendered, setRendered] = useState(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (notice) {
      setRendered(notice);
      setClosing(false);
    } else if (rendered) {
      setClosing(true);
      const timer = setTimeout(() => setRendered(null), 250);
      return () => clearTimeout(timer);
    }
  }, [notice]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(onClose, 5000);
    return () => clearTimeout(timer);
  }, [notice, onClose]);

  if (!rendered) return null;

  const styles = {
    error:   { ring: 'border-red-500/25',     tile: 'bg-red-500/10 border-red-500/25',         icon: 'text-red-400',     glow: 'shadow-[0_20px_60px_-15px_rgba(239,68,68,0.35)]' },
    warning: { ring: 'border-yellow-500/25',  tile: 'bg-yellow-500/10 border-yellow-500/25',   icon: 'text-yellow-400',  glow: 'shadow-[0_20px_60px_-15px_rgba(234,179,8,0.30)]' },
    info:    { ring: 'border-emerald-500/25', tile: 'bg-emerald-500/10 border-emerald-500/25', icon: 'text-emerald-400', glow: 'shadow-[0_20px_60px_-15px_rgba(16,185,129,0.35)]' },
  };
  const s = styles[rendered.type] || styles.info;

  return (
    <>
      <style>{`
        @keyframes toastIn  { from { opacity: 0; transform: translate(-50%, -16px) scale(0.96); filter: blur(6px); } to { opacity: 1; transform: translate(-50%, 0) scale(1); filter: blur(0); } }
        @keyframes toastOut { from { opacity: 1; transform: translate(-50%, 0) scale(1); } to { opacity: 0; transform: translate(-50%, -16px) scale(0.96); } }
      `}</style>
      <div
        className="fixed left-1/2 z-[200] w-[92%] max-w-md"
        style={{
          top: 'max(env(safe-area-inset-top), 16px)',
          animation: closing ? 'toastOut 0.25s ease forwards' : 'toastIn 0.45s cubic-bezier(0.22,1,0.36,1) forwards',
        }}
      >
        <div className={`vr-bar relative flex items-start gap-3 p-3 pr-2 rounded-[22px] border ${s.ring} ${s.glow}`}>
          <div className={`w-10 h-10 rounded-2xl border ${s.tile} grid place-items-center shrink-0`}>
            <Gem className={`w-4 h-4 ${s.icon}`} fill="currentColor" />
          </div>
          <div className="flex-1 min-w-0 py-0.5">
            {rendered.title && (
              <p className="text-[13.5px] font-semibold text-white leading-tight">{rendered.title}</p>
            )}
            <p className="text-[13px] text-zinc-400 leading-snug mt-0.5">{rendered.message}</p>
            {rendered.action && (
              <button
                onClick={rendered.action.onClick}
                className={`mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold ${s.icon} hover:opacity-80 transition-opacity`}
              >
                {rendered.action.label} <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button onClick={onClose} className="vr-icon-btn !w-8 !h-8 shrink-0" aria-label="Cerrar">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </>
  );
}

function ComingSoonRibbon({ text = 'Próximamente' }) {
  const containerRef = useRef(null);
  const [ribbon, setRibbon] = useState({ width: 0, angle: 0 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      const diagonal = Math.hypot(width, height);
      const angleDeg = Math.atan2(height, width) * (180 / Math.PI);
      setRibbon({ width: diagonal, angle: angleDeg });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden pointer-events-none rounded-[4rem] z-[2]">
      <div
        className="absolute left-1/2 top-1/2 flex items-center justify-center shadow-[0_4px_20px_rgba(0,0,0,0.4)]"
        style={{
          width: `${ribbon.width}px`,
          height: '46px',
          transform: `translate(-50%, -50%) rotate(${ribbon.angle}deg)`,
          background: `repeating-linear-gradient(
            45deg,
            #f97316 0px,
            #f97316 22px,
            #0a0a0a 22px,
            #0a0a0a 44px
          )`,
        }}
      >
        <span
          className="font-black uppercase tracking-[0.35em] text-sm whitespace-nowrap px-4 py-1 bg-black/85 text-orange-400"
        >
          {text}
        </span>
      </div>
    </div>
  );
}

const App = () => {
  const [step, setStep] = useState('upload');
  const [analysisMode, setAnalysisMode] = useState('video');
  const [selectedPlatform, setSelectedPlatform] = useState(null);
  const [selectedFollowerRange, setSelectedFollowerRange] = useState(null);
  const [selectedObjetivo, setSelectedObjetivo] = useState('ventas');
  const [selectedNicho, setSelectedNicho] = useState('producto_fisico');
  const [pendingVideoFile, setPendingVideoFile] = useState(null);
  const [pendingVideoUrl, setPendingVideoUrl] = useState(null); 
  const [scriptText, setScriptText] = useState('');
  const [completedSteps, setCompletedSteps] = useState([]);
  const [currentHistoryId, setCurrentHistoryId] = useState(null);
  const [history, setHistory] = useState([]);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState(null);
  const [gemNotice, setGemNotice] = useState(null); 
  const [analysisProgress, setAnalysisProgress] = useState(0);
 const [session, setSession] = useState(null);
 const [authChecked, setAuthChecked] = useState(false); 
  const [aiResult, setAiResult] = useState(null);
  const [userCount, setUserCount] = useState(0);
  const [isLoadingCount, setIsLoadingCount] = useState(true);
  const [statusText, setStatusText] = useState('');
  const [showChat, setShowChat] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [userInput, setUserInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [gems, setGems] = useState(null);
  const [showGemStore, setShowGemStore] = useState(false);
  const [gemError, setGemError] = useState(null);
  const [uploadedVideoPath, setUploadedVideoPath] = useState(null);
  const [uploadedVideoMime, setUploadedVideoMime] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

   // ← ACÁ VA LO NUEVO
  const [showWelcome, setShowWelcome] = useState(false);

  useEffect(() => {
    const seenWelcome = localStorage.getItem('virax_welcome_seen');
    if (!seenWelcome) {
      setShowWelcome(true);
    }
  }, []);

  const dismissWelcome = () => {
    localStorage.setItem('virax_welcome_seen', 'true');
    setShowWelcome(false);
  };

  // ← DESPUÉS de todos los useState
  const CHAT_MESSAGE_LIMIT = 20;
  const chatLimitReached = chatMessages.length >= CHAT_MESSAGE_LIMIT;

  const countWords = (str) => str.trim() === '' ? 0 : str.trim().split(/\s+/).length;
  const CHAT_WORD_LIMIT = 1000;
  const toggleStep = (index) => {
    setCompletedSteps(prev =>
      prev.includes(index) ? prev.filter(i => i !== index) : [...prev, index]
    );
  };
  
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
useEffect(() => {
  const handleOrientation = (e) => {
    const x = Math.min(Math.max(e.gamma / 90, -1), 1);
    const y = Math.min(Math.max(e.beta / 90, -1), 1);   //captureFrames
    setTilt({ x, y });
  };
  window.addEventListener('deviceorientation', handleOrientation);                 //const [selectedObjetivo, setSelectedObjetivo] = useState('ventas');
  return () => window.removeEventListener('deviceorientation', handleOrientation);
}, []);

const [businessContext, setBusinessContext] = useState('');

  const chatEndRef = useRef(null);
  const scrollToBottom = () => chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });   //<header className="relative z-10 p-6 flex justify-between items-center max-w-7xl mx-auto border-b border-white/5 backdrop-blur-md">

  useEffect(() => {
    if (showChat) scrollToBottom();    //detectCutRate
  }, [chatMessages, isTyping]);

  useEffect(() => {
  if (!session?.user) return;
  const params = new URLSearchParams(window.location.search);
  if (params.get('payment') !== 'success') return;

  window.history.replaceState({}, '', '/');
  const reloadGems = async () => {
    const userId = session.user.id;
    await new Promise((r) => setTimeout(r, 4000));
    const { data } = await supabase.functions.invoke('get-gems', { body: { userId } });
    if (data?.balance !== undefined) {
      setGems(data.balance);
      setGemNotice({ type: 'info', title: 'Pago exitoso', message: 'Tus gemas fueron acreditadas.' });
    } else {
      setGemNotice({ type: 'warning', title: 'Pago procesado', message: 'Si las gemas no aparecen, recarga la página.' });
    }
  };
  reloadGems();
}, [session]);

  useEffect(() => {
  if (!session?.user) return;
  initBilling({
    onCredited: (newBalance) => {
      setGems(newBalance);
      setShowGemStore(false);
      setGemNotice({ type: 'info', title: 'Compra exitosa', message: 'Tus gemas fueron acreditadas.' });
    },
    onError: (msg) => setGemNotice({ type: 'error', title: 'Error en la compra', message: msg }),
  });
}, [session]);

const handleBuy = async (pkg) => {
  if (!Capacitor.isNativePlatform()) return handleBuyGems(pkg); // Mercado Pago solo en web
  try {
    setGemError(null);
    await buyWithPlay(pkg.productId);
  } catch (err) {
    setGemError(err.message || 'No se pudo iniciar la compra.');
  }
};

  useEffect(() => {
  supabase.auth.getSession().then(({ data: { session } }) => {
    setSession(session);
    setAuthChecked(true);
  });

  const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
    setSession(session);
    setAuthChecked(true);
  });

  return () => subscription.unsubscribe();
}, []);

  // Reemplazá el useEffect de initUser por este:
useEffect(() => {
  if (!authChecked || !session?.user) {
    if (authChecked) setIsLoadingCount(false);
    return;
  }

  const initUser = async () => {
    try {
      const userId = session.user.id; // UUID de Supabase Auth, ya no es aleatorio

      const { data: gemsData, error: gemsError } = await supabase.functions.invoke('get-gems', { body: { userId } });
      setGems(!gemsError && gemsData?.balance !== undefined ? gemsData.balance : 150);

      const { data: historyData } = await supabase
        .from('analysis_history').select('*').eq('user_id', userId)
        .order('created_at', { ascending: false }).limit(20);
      if (historyData) setHistory(historyData);

      const { error: upsertError } = await supabase
        .from('user_visits').upsert({ user_id: userId }, { onConflict: 'user_id', ignoreDuplicates: true });
      const { data: statsData } = await supabase
        .from('app_stats').select('total_users').eq('id', 1).single();
      const currentCount = statsData?.total_users || 0;
      if (!upsertError) {
        // upsert con ignoreDuplicates devuelve sin error tanto si insertó como si ya existía;
        // si querés contar sólo altas nuevas, lo ideal es que el backend te devuelva si fue insert o no
        setUserCount(currentCount);
      } else {
        setUserCount(currentCount);
      }
    } catch (error) {
      console.error('Error init:', error);
    } finally {
      setIsLoadingCount(false);
    }
  };
  initUser();
}, [authChecked, session]);

  useEffect(() => {
  if (!Capacitor.isNativePlatform()) return;

  const listenerPromise = CapacitorApp.addListener('appUrlOpen', async ({ url }) => {
    if (!url.startsWith('redxax://login-callback')) return;

    try { await Browser.close(); } catch (_) {}

    if (url.includes('code=')) {
      // Flujo PKCE
      const { error } = await supabase.auth.exchangeCodeForSession(url);
      if (error) console.error('Error exchangeCodeForSession:', error);
    } else if (url.includes('access_token=')) {
      // Flujo implícito — tokens vienen en el fragmento
      const hash = url.split('#')[1];
      const params = new URLSearchParams(hash);
      const access_token = params.get('access_token');
      const refresh_token = params.get('refresh_token');
      if (access_token && refresh_token) {
        const { error } = await supabase.auth.setSession({ access_token, refresh_token });
        if (error) console.error('Error setSession:', error);
      }
    }
  });

  return () => { listenerPromise.then(sub => sub.remove()); };
}, []);

const handleLogout = async () => {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  } catch (err) {
    console.error('Error al cerrar sesión:', err);
    setGemNotice({
      type: 'error',
      title: 'No se pudo cerrar sesión',
      message: 'Intentá de nuevo en unos segundos.',
    });
    return;
  }

  // Limpia el estado en memoria para que el próximo usuario no vea datos del anterior
  setGems(null);
  setHistory([]);
  setAiResult(null);
  setChatMessages([]);
  setCurrentHistoryId(null);
  setUploadedVideoPath(null);
  setUploadedVideoMime(null);
  setPendingVideoFile(null);
  setPendingVideoUrl(null);
  setVideoPreviewUrl(null);
  setShowChat(false);
  setShowGemStore(false);
  setStep('upload');
};
  

  const handleBuyGems = async (pkg) => {
  const userId = session.user.id;
    try {
      setGemError(null);
      const { data, error } = await supabase.functions.invoke('create-mp-preference', {
        body: { gems: pkg.gems, price: pkg.price, label: pkg.label, userId }
      });
      if (error || !data?.init_point) throw new Error('No se pudo crear la preferencia');
      window.location.href = data.init_point;
    } catch (err) {
      setGemError('Error al iniciar el pago. Intentá de nuevo.');
    }
  };

  // ── FIX: deductGems ──────────────────────────────────────────
// El cambio está en el bloque if (error): ahora lee el body real 
// de la respuesta para que puedas ver qué está tirando la función.

// ── FIX: deductGems ──────────────────────────────────────────
// El cambio está en el bloque if (error): ahora lee el body real
// de la respuesta para que puedas ver qué está tirando la función.

const deductGems = async (amount, reason) => {
  const userId = session?.user?.id;
  if (!userId) {
    setGemNotice({
      type: 'error',
      title: 'Sesión no encontrada',
      message: 'Tu sesión expiró. Volvé a iniciar sesión para continuar.',
    });
    return false;
  }

  try {
    const { data, error } = await supabase.functions.invoke('deduct-gems', {
      body: { userId, amount, reason }
    });

    if (error) {
      let errorBody = '';
      try { errorBody = await error.context?.text?.(); } catch (_) {}
      console.error('deduct-gems error (status):', error.message);
      console.error('deduct-gems error (body):', errorBody);

      setGemNotice({
        type: 'error',
        title: 'Error al procesar gemas',
        message: errorBody || error.message || 'Algo salió mal. Intentá de nuevo en unos segundos.',
      });
      return false;
    }

    if (!data?.success) {
      if (data?.error === 'Saldo insuficiente') {
        setGemNotice({
          type: 'warning',
          title: 'Gemas insuficientes',
          message: `Tenés ${data.balance} 💎 y necesitás ${amount} 💎 para este análisis.`,
          action: { label: 'Recargar gemas', onClick: () => { setShowGemStore(true); setGemNotice(null); } },
        });
      } else {
        console.error('deduct-gems logic error:', data);
        setGemNotice({
          type: 'error',
          title: 'Error al procesar gemas',
          message: data?.error || 'Intentá de nuevo en unos segundos.',
        });
      }
      return false;
    }

    setGems(data.newBalance);
    return true;

  } catch (err) {
    console.error('deduct-gems exception:', err);
    setGemNotice({
      type: 'error',
      title: 'Error inesperado',
      message: 'No pudimos procesar las gemas. Intentá de nuevo.',
    });
    return false;
  }
};

const saveChatToHistory = async (messages) => {
  if (!currentHistoryId) return;
  await supabase
    .from('analysis_history')
    .update({ chat_messages: messages })
    .eq('id', currentHistoryId);
};

  const saveAnalysisToHistory = async (result, mode) => {
  const userId = session.user.id;
  if (!userId) return;
  const title = `${result.industria || 'Contenido'} — ${result.platform || mode}`;
    const { data, error } = await supabase
      .from('analysis_history')
      .insert({ user_id: userId, title, mode, analysis_data: result })
      .select().single();
    if (!error && data) {
      setHistory(prev => [data, ...prev]);
      setCurrentHistoryId(data.id);
    } 
  };

const extractFlags = (strategyText) => {
  try {
    const match = strategyText.match(/---FLAGS---\s*([\s\S]*?)\s*---END---/);
    if (!match) {
      console.warn('[extractFlags] Bloque FLAGS no encontrado');
      return {};
    }
    return JSON.parse(match[1]);
  } catch (err) {
    console.warn('[extractFlags] Error parseando FLAGS:', err.message);
    return {};
  }
};

const stripFlags = (strategyText) =>
  strategyText.replace(/---FLAGS---[\s\S]*?---END---/, '').trim();






const [nichoSugerido, setNichoSugerido] = useState('');



const runNicheSuggestion = async (videoFile, platform) => {
  setStep('analyzing');
  setAnalysisMode('video');
  setStatusText("Preparando el video...");
  setAnalysisProgress(5);

  try {
    // ── Comprime solo si el archivo supera el límite de subida ──
    const finalFile = await compressVideoIfNeeded(videoFile, (pct) => {
      setStatusText(`Comprimiendo video... ${pct}%`);
      setAnalysisProgress(5 + Math.round(pct * 0.25)); // ocupa el tramo 5% → 30%
    });

    setStatusText("Viendo el video...");
    setAnalysisProgress(35);

    const safeName = finalFile?.name
      ?.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '') || 'video.mp4';
    const storagePath = `temp-analysis/${Date.now()}-${safeName}`;
    const mimeType = finalFile.type || 'video/mp4';

    const { error: uploadError } = await supabase.storage
      .from('videos').upload(storagePath, finalFile, { contentType: mimeType, upsert: true });
    if (uploadError) throw new Error("Error subiendo video: " + uploadError.message);

    setUploadedVideoPath(storagePath);
    setUploadedVideoMime(mimeType);

    setStatusText("Analizando el contenido...");
    setAnalysisProgress(50);

    const { data, error } = await supabase.functions.invoke('gemini-proxy', {
      body: {
        text: buildNicheSuggestionPrompt(),
        storagePath,
        videoMimeType: mimeType,
        videoFps: REVIEW_CONFIG.nicheSuggestion.videoFps,
        model: REVIEW_CONFIG.nicheSuggestion.model,
        mediaResolution: REVIEW_CONFIG.nicheSuggestion.media_resolution,
        thinkingLevel: REVIEW_CONFIG.nicheSuggestion.thinkingConfig.thinkingLevel,
        expectsJson: false,
        temperature: REVIEW_CONFIG.nicheSuggestion.temperature,
        maxOutputTokens: 870,
      }
    });
    if (error) throw new Error(error.message);

    const sugerido = extractGeminiText(data).trim();
    setNichoSugerido(sugerido || '');
    setAnalysisProgress(100);
    setTimeout(() => setStep('validation'), 300);

  } catch (err) {
    console.warn('No se pudo sugerir nicho, seguimos sin sugerencia:', err.message);
    setNichoSugerido('');
    setStep('validation');
  }
};

const runDeepAnalysis = async (videoFile, platform, industria) => {
  const cost = 100;
  const approved = await deductGems(cost, 'video:deep_analysis');
  if (!approved) return;

  setStep('analyzing');
  setAnalysisMode('video');
  setAnalysisProgress(10);
  setStatusText('Preparando el video...');

  try {
    let storagePath = uploadedVideoPath;
    let mimeType = uploadedVideoMime;

    // Fallback: si por algo no quedó subido antes, lo comprimimos y subimos ahora
    if (!storagePath) {
      const finalFile = await compressVideoIfNeeded(videoFile, (pct) => {
        setStatusText(`Comprimiendo video... ${pct}%`);
        setAnalysisProgress(10 + Math.round(pct * 0.15)); // 10% → 25%
      });

      const safeName = finalFile?.name
        ?.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '') || 'video.mp4';
      storagePath = `temp-analysis/${Date.now()}-${safeName}`;
      mimeType = finalFile.type || 'video/mp4';

      const { error: uploadError } = await supabase.storage
        .from('videos').upload(storagePath, finalFile, { contentType: mimeType, upsert: true });
      if (uploadError) throw new Error('Error subiendo video: ' + uploadError.message);
    }

    setAnalysisProgress(30);
    setStatusText('Analizando el hook...');

    const cfg = REVIEW_CONFIG;

    const [hookRes, desarrolloRes] = await Promise.all([
      supabase.functions.invoke('gemini-proxy', {
        body: {
          text: buildHookAnalysisPrompt(platform, industria, selectedObjetivo, businessContext),
          storagePath,
          videoMimeType: mimeType,
          videoFps: cfg.hook.videoFps,
          videoStartOffset: cfg.hook.videoStartOffset,
          videoEndOffset: cfg.hook.videoEndOffset,
          temperature: cfg.hook.temperature,
          model: cfg.hook.model,
          mediaResolution: cfg.hook.media_resolution,
          thinkingLevel: cfg.hook.thinkingConfig.thinkingLevel,
          expectsJson: true,
          maxOutputTokens: 2048,
        },
      }),
      supabase.functions.invoke('gemini-proxy', {
        body: {
          text: buildDesarrolloAnalysisPrompt(platform, industria, selectedObjetivo, businessContext),
          storagePath,
          videoMimeType: mimeType,
          videoFps: cfg.desarrollo.videoFps,
          temperature: cfg.desarrollo.temperature,
          model: cfg.desarrollo.model,
          mediaResolution: cfg.desarrollo.media_resolution,
          thinkingLevel: cfg.desarrollo.thinkingConfig.thinkingLevel,
          expectsJson: false,
          maxOutputTokens: 2048,
        },
      }),
    ]);

    if (hookRes.error) throw new Error(hookRes.error.message);
    if (desarrolloRes.error) throw new Error(desarrolloRes.error.message);

    const hookAnalysis = extractGeminiText(hookRes.data);
    const desarrolloAnalysis = extractGeminiText(desarrolloRes.data);

    setAnalysisProgress(70);
    setStatusText('Redactando la devolución final...');

    const { data: sintesisData, error: sintesisError } = await supabase.functions.invoke('gemini-proxy', {
      body: {
        text: buildFinalReviewPrompt(hookAnalysis, desarrolloAnalysis, platform, industria, selectedObjetivo, businessContext),
        temperature: cfg.sintesis.temperature,
        model: cfg.sintesis.model,
        tools: cfg.sintesis.tools, // 👈 AGREGAR ESTA LÍNEA
        thinkingLevel: cfg.sintesis.thinkingConfig.thinkingLevel,
        expectsJson: false,
        maxOutputTokens: 3072,
      },
    });
    if (sintesisError) throw new Error(sintesisError.message);

    const reviewText = extractGeminiText(sintesisData);

    const finalResult = {
      reviewText,
      hookAnalysis,
      desarrolloAnalysis,
      industria,
      platform,
      objetivo: selectedObjetivo,
    };

    setAiResult(finalResult);
    setCompletedSteps([]);
    setChatMessages([{
      role: 'bot',
      text: '¡Listo! Analicé el video completo. ¿Sobre qué parte querés que profundicemos?',
    }]);

    setAnalysisProgress(100);
    await saveAnalysisToHistory(finalResult, 'video');
    setTimeout(() => setStep('results'), 300);

  } catch (err) {
    console.error('Error en análisis de video:', err);
    alert('Error en el análisis: ' + err.message);
    setStep('upload');
  }
};

const runScriptAnalysis = async (platform, followerRange) => {
  if (!scriptText.trim()) {
    alert('Escribí el guion antes de analizar.');
    return;
  }

  const cost = 50;
  const approved = await deductGems(cost, 'script');
  if (!approved) return;

  setStep('analyzing');
  setAnalysisMode('script');
  setStatusText("Leyendo el guion...");
  setAnalysisProgress(15);

  try {
    setAnalysisProgress(25);
    setStatusText("Analizando estructura del guion...");

    const viewerPrompt = `
${buildViewerBrainPrompt(platform, selectedNicho)}

IMPORTANTE: No hay video. Analizá únicamente el texto del guion que sigue.
Evaluá el hook, el ritmo narrativo, las capas de compra y la retención basándote
solo en las palabras, el orden de las ideas y la estructura del mensaje.
Lo que no se puede evaluar sin video (producción, música, edición) marcalo como "No evaluable — solo guion".

GUION A ANALIZAR:
"${scriptText}"
`;

    const { data: call1Data, error: call1Error } = await supabase.functions.invoke('gemini-proxy', {
      body: { text: viewerPrompt, maxOutputTokens: 4096 }
    });
    if (call1Error) throw call1Error;
    const viewerAnalysis = extractGeminiText(call1Data);

    setAnalysisProgress(50);
    setStatusText("Evaluando potencial de ventas...");

    const { data: call2Data, error: call2Error } = await supabase.functions.invoke('gemini-proxy', {
      body: {
        text: buildStrategyBrainPrompt(viewerAnalysis, platform, selectedObjetivo, {
        industria: selectedNicho,
        palanca_psicologica: 'Curiosidad / Retención',
        criterio_evaluacion: '',
        }, {}),
        maxOutputTokens: 6144
      }
    });
    if (call2Error) throw call2Error;
    const strategyRaw = extractGeminiText(call2Data);

    const flags = extractFlags(strategyRaw);
    const strategyAnalysis = stripFlags(strategyRaw);
    console.log('[VIRAX Script] Flags detectados:', flags);

    setAnalysisProgress(80);
    setStatusText("Calculando scores...");

    const { data: call3Data, error: call3Error } = await supabase.functions.invoke('gemini-proxy', {
      body: {
        text: buildScoringBrainPrompt(
  '',
  strategyAnalysis,
  viewerAnalysis,
  platform,
  selectedObjetivo,
  {
    industria: selectedNicho,
    palanca_psicologica: 'Curiosidad / Retención',
    palanca_detectada: 'Curiosidad / Retención',
    criterio_evaluacion: '',
  },
  flags,
  null,
  null
),
        expectsJson: true,
        maxOutputTokens: 8192
      }
    });
    if (call3Error) throw call3Error;

    const parsed = safeParseJSON(extractGeminiText(call3Data), 'scoring-script');

    // ← scoring determinístico encima de lo que tiró la IA
    const parsedFinal = applyDeterministicScoring(parsed, flags, selectedNicho);

    setAnalysisProgress(95);
    setStatusText("Preparando tu análisis...");

    const finalResult = {
      ...parsedFinal,
      objetivo: selectedObjetivo,
      _flags: flags,
    };

    setAiResult(finalResult);
    setCompletedSteps([]);
    setChatMessages([{
      role: 'bot',
      text: `Guion analizado. Potencial de venta: ${finalResult.salesScore?.score ?? '—'}% | Potencial viral: ${finalResult.viralScore?.score ?? '—'}%. ¿Querés mejorar algo específico?`
    }]);

    setAnalysisProgress(100);
    await saveAnalysisToHistory(finalResult, 'script');
    setTimeout(() => setStep('results'), 500);

  } catch (err) {
    console.error('Error análisis de guion:', err);
    alert('Error en el análisis. Revisá la consola.');
    setStep('upload');
  }
};


const sendMessage = async () => {
  if (!userInput.trim() || isTyping) return;

  const newMessages = [...chatMessages, { role: 'user', text: userInput }];
  setChatMessages(newMessages);
  setUserInput("");
  setIsTyping(true);

  try {
    // ── FIX: nombres correctos, coinciden con lo que devuelve runVideoReview ──
    const aiContext = {
  reviewText: aiResult?.reviewText,
  hookAnalysis: aiResult?.hookAnalysis,
  desarrolloAnalysis: aiResult?.desarrolloAnalysis,
  industria: aiResult?.industria,
  platform: aiResult?.platform,
  objetivo: aiResult?.objetivo,
};

    const systemPrompt = buildChatSystemPrompt();
    const contextBlock = buildChatContextBlock(aiContext);

    // DESPUÉS (con límite):
    const MAX_HISTORY_TURNS = 8;
    const history = newMessages.slice(0, -1).slice(-MAX_HISTORY_TURNS);
    const currentMessage = newMessages[newMessages.length - 1];

    const historyFormatted = history
      .map(m => `${m.role === 'user' ? '👤 USUARIO' : '🤖 VIRAX'}: ${m.text}`)
      .join('\n\n');

    // ── FIX: el contxto ahora SÍ está en elprompt final ──
    const fullPrompt = `
${systemPrompt}

════════════════════════════════
CONTEXTO DEL VIDEO ANALIZADO:
${contextBlock}
════════════════════════════════
HISTORIAL DE CONVERSACIÓN:
${historyFormatted || '(primera interacción)'}
════════════════════════════════

👤 USUARIO AHORA DICE:
${currentMessage.text}

🤖 VIRAX RESPONDE:`;

    const { data, error } = await supabase.functions.invoke('gemini-proxy', {
      body: { text: fullPrompt, maxOutputTokens: 2048, temperature: 0.75 }
    });

    if (error) {
      let rawBody = '';
      try { rawBody = await error.context?.text?.(); } catch (_) {}
      throw new Error(rawBody || error.message || 'Error en Edge Function');
    }
    if (!data) throw new Error('Respuesta vacía del proxy');

    const botResponse =
      data?.candidates?.[0]?.content?.parts?.[0]?.text
      ?? data?.candidates?.[0]?.content?.parts?.map(p => p.text).filter(Boolean).join('')
      ?? data?.text
      ?? null;

    if (!botResponse) {
      console.error('Respuesta inesperada del proxy:', JSON.stringify(data));
      throw new Error('No se pudo extraer texto de la respuesta');
    }

    const updatedMessages = [...newMessages, { role: 'bot', text: botResponse }];
    setChatMessages(updatedMessages);
    await saveChatToHistory(updatedMessages);

  } catch (err) {
    console.error("Error Chat:", err);
    setChatMessages([...newMessages, {
      role: 'bot',
      text: `❌ Error: ${err.message || 'Se cortó la conexión. Intentá de nuevo.'}`
    }]);
  } finally {
    setIsTyping(false);
  }
};

  const progressPercent = (userCount / 500) * 100;

  const platformColors = {
    tiktok: 'text-pink-400',
    reels:  'text-purple-400',
    shorts: 'text-red-400',
  };

  const platformBars = {
    tiktok: 'bg-pink-500/30 border-pink-500/40',
    reels:  'bg-purple-500/30 border-purple-500/40',
    shorts: 'bg-red-500/30 border-red-500/40',
  };

  const objetivo = aiResult?.objetivo || 'ventas';  // ← acá} //setAiResult(parsed);

  const handleVideoFile = (file) => {
    if (!file) return;
    if (file.type && !file.type.startsWith('video/')) {
      setGemNotice({ type: 'warning', title: 'Formato no soportado', message: 'Elegí un archivo de video.' });
      return;
    }
    const url = URL.createObjectURL(file);
    setVideoPreviewUrl(url);
    setPendingVideoFile(file);
    setPendingVideoUrl(url);
    setAnalysisMode('video');
    setStep('platform_select');
  };

  const sendFromQuickAsk = () => {
    if (!userInput.trim() || isTyping || chatLimitReached) return;
    setShowChat(true);
    sendMessage();
  };

  if (window.location.pathname === '/privacy') {
    return <PrivacyPolicy />;
  }

  if (!authChecked) {
    return (
      <div className="vr min-h-screen bg-[#020203] grid place-items-center">
        <style>{THEME_CSS}</style>
        <div className="relative grid place-items-center">
          <div className="absolute w-24 h-24 rounded-full bg-emerald-500/20 blur-2xl animate-pulse" />
          <img src={logo} alt="VIRAX" className="relative w-12 h-12 object-contain vr-rise" />
        </div>
      </div>
    );
  }

  if (!session) {
    return <Login />;
  }

  const meta = session.user.user_metadata || {};
  const firstName = (meta.full_name || meta.name || '').trim().split(' ')[0];
  const avatarUrl = meta.avatar_url || meta.picture;
  const initial = (firstName || session.user.email || 'V').charAt(0).toUpperCase();
  const analysesLeft = gems != null ? Math.floor(gems / 100) : null;

  const PLATFORM_OPTIONS = [
    { id: 'tiktok', name: 'TikTok', sub: 'FYP',      mono: 'TT', tint: 'from-pink-500/25 to-pink-500/5 text-pink-300 border-pink-400/20' },
    { id: 'reels',  name: 'Reels',  sub: 'Explorar', mono: 'IG', tint: 'from-purple-500/25 to-purple-500/5 text-purple-300 border-purple-400/20' },
    { id: 'shorts', name: 'Shorts', sub: 'Feed',     mono: 'YT', tint: 'from-red-500/25 to-red-500/5 text-red-300 border-red-400/20' },
  ];
  const FOLLOWER_OPTIONS = [
    { id: 'nano',  range: '0 – 1K',     label: 'Nano',  level: 1 },
    { id: 'micro', range: '1K – 10K',   label: 'Micro', level: 2 },
    { id: 'mid',   range: '10K – 100K', label: 'Mid',   level: 3 },
    { id: 'macro', range: '100K+',      label: 'Macro', level: 4 },
  ];
  const NICHO_OPTIONS = [
    { id: 'producto_fisico',    label: 'Producto físico'      },
    { id: 'curso',              label: 'Curso / Info'         },
    { id: 'servicio',           label: 'Servicio'             },
    { id: 'inmobiliaria',       label: 'Inmobiliaria'         },
    { id: 'app_software',       label: 'App / Software'       },
    { id: 'restaurante_comida', label: 'Restaurante / Comida' },
    { id: 'otro',               label: 'Otro / General'       },
  ];
  const platformLabel = (id) => PLATFORM_OPTIONS.find(p => p.id === id)?.name || id;

  return (
    <div className="vr min-h-screen bg-[#020203] text-zinc-100 selection:bg-emerald-500/40 overflow-x-hidden">
      <style>{THEME_CSS}</style>
      <AmbientBackground />

      {/* ── BIENVENIDA ── */}
      {showWelcome && (
        <div className="fixed inset-0 z-[150] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-xl vr-fade">
          <div className="vr-sheet vr-sheet-in relative w-full sm:max-w-2xl rounded-t-[32px] sm:rounded-[32px] max-h-[92vh] overflow-y-auto custom-scrollbar">
            <div className="sm:hidden mx-auto mt-3 w-10 h-1 rounded-full bg-white/15" />
            <div className="p-6 sm:p-10" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
              <div className="flex items-center gap-3 mb-8">
                <div className="w-11 h-11 rounded-2xl bg-white/[0.04] border border-white/10 grid place-items-center">
                  <img src={logo} alt="VIRAX" className="w-7 h-7 object-contain" />
                </div>
                <span className="vr-eyebrow">Bienvenido a VIRAX</span>
              </div>

              <h2 className="text-[30px] sm:text-[40px] font-semibold tracking-[-0.04em] leading-[1.05] mb-5">
                <span className="vr-grad-ink">Análisis de video</span><br />
                <span className="vr-grad-ink">impulsado por </span><span className="vr-grad-em">IA</span>
              </h2>

              <div className="space-y-4 text-zinc-400 text-[15px] leading-relaxed">
                <p>VIRAX ayuda a creadores, empresas y agencias a optimizar sus videos antes de publicarlos en TikTok, Instagram Reels y YouTube Shorts.</p>
                <p>A diferencia de herramientas que solo generan una puntuación o una opinión general, VIRAX realiza un análisis profundo del comportamiento del contenido segundo a segundo, identificando fortalezas, debilidades y oportunidades de mejora mediante un proceso de razonamiento estructurado.</p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 mt-8">
                <div className="rounded-[22px] border border-white/[0.07] bg-white/[0.02] p-5">
                  <p className="vr-eyebrow !text-emerald-400 mb-4">Cómo funciona</p>
                  <ol className="space-y-3 text-[13.5px] text-zinc-300 leading-snug">
                    {[
                      'Subís tu video y la IA lo analiza de forma multimodal.',
                      'El sistema examina por separado el hook y el desarrollo.',
                      'Identifica fortalezas y problemas usando solo evidencia observable.',
                      'Determina la causa raíz de cada problema detectado.',
                      'Genera recomendaciones específicas y justificadas para mejorar el contenido.',
                    ].map((t, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="vr-mono text-[10px] text-zinc-600 pt-[3px] w-4 shrink-0">0{i + 1}</span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ol>
                </div>
                <div className="rounded-[22px] border border-white/[0.07] bg-white/[0.02] p-5">
                  <p className="vr-eyebrow !text-emerald-400 mb-4">Qué vas a obtener</p>
                  <ul className="space-y-3 text-[13.5px] text-zinc-300 leading-snug">
                    {[
                      'Un diagnóstico técnico sobre la capacidad de tu video para captar y mantener atención.',
                      'Recomendaciones concretas y ejecutables para tu próxima grabación o edición.',
                      'Un análisis pensado para feeds saturados, no consejos genéricos de marketing.',
                    ].map((t, i) => (
                      <li key={i} className="flex gap-3">
                        <span className="w-4 h-4 rounded-full bg-emerald-400/15 grid place-items-center shrink-0 mt-[1px]">
                          <Check className="w-2.5 h-2.5 text-emerald-300" strokeWidth={3} />
                        </span>
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <button onClick={dismissWelcome} className="vr-btn vr-btn-primary w-full mt-8 !h-[52px] text-[15px]">
                Entendido <ArrowRight className="w-4 h-4" />
              </button>

              <p className="text-center text-[12px] text-zinc-600 mt-4">
                Para ver las condiciones y política de privacidad, accedé a{' '}
                <a href="https://redxax.vercel.app/privacy" target="_blank" rel="noopener noreferrer" className="text-zinc-400 hover:text-emerald-300 underline underline-offset-2 transition-colors">
                  este link
                </a>.
              </p>
            </div>
          </div>
        </div>
      )}

      <GemToast notice={gemNotice} onClose={() => setGemNotice(null)} />

      {/* ── TIENDA DE GEMAS ── */}
      {showGemStore && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-4 bg-black/70 backdrop-blur-xl vr-fade"
          onClick={() => setShowGemStore(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="vr-sheet vr-sheet-in relative w-full sm:max-w-md rounded-t-[32px] sm:rounded-[32px] max-h-[92vh] overflow-y-auto custom-scrollbar"
          >
            <div className="sm:hidden mx-auto mt-3 w-10 h-1 rounded-full bg-white/15" />
            <div className="p-6 sm:p-8" style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}>
              <div className="flex items-start justify-between mb-6">
                <div>
                  <p className="vr-eyebrow mb-2">Gemas</p>
                  <h2 className="text-[26px] font-semibold tracking-[-0.03em] leading-tight">Recargá tu saldo</h2>
                </div>
                <button onClick={() => setShowGemStore(false)} className="vr-icon-btn -mr-1.5" aria-label="Cerrar">
                  <X className="w-[18px] h-[18px]" />
                </button>
              </div>

              <div className="flex items-center justify-between rounded-[20px] border border-white/[0.07] bg-white/[0.02] px-5 py-4 mb-6">
                <span className="text-[13px] text-zinc-500">Saldo actual</span>
                <span className="flex items-center gap-2">
                  <Gem className="w-4 h-4 text-emerald-400" fill="currentColor" />
                  <span className="vr-num text-xl font-semibold tracking-tight">{gems ?? '—'}</span>
                </span>
              </div>

              <div className="space-y-3 mb-6">
                {GEM_PACKAGES.map((pkg) => {
                  const isElite = pkg.id === 'elite';
                  const savings = pkg.id === 'pro' ? 'Ahorrás 50% vs Starter' : isElite ? 'Ahorrás 75% vs Starter' : null;
                  const inner = (
                    <button
                      onClick={() => handleBuy(pkg)}
                      className={`group relative w-full flex items-center justify-between gap-4 p-4 pr-5 text-left transition-all duration-300 active:scale-[0.985]
                        ${isElite ? 'rounded-[21px] bg-[#0b0b0d] hover:bg-[#121008]'
                          : pkg.popular ? 'rounded-[22px] border border-emerald-400/40 bg-gradient-to-b from-emerald-500/[0.12] to-emerald-500/[0.03] hover:border-emerald-400/70 shadow-[0_0_0_4px_rgba(16,185,129,0.06)]'
                          : 'rounded-[22px] border border-white/[0.08] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'}`}
                    >
                      {isElite && <span className="vr-gold-badge absolute -top-2.5 left-5 px-2.5 h-5 grid place-items-center rounded-full text-[10px] font-bold uppercase tracking-[0.12em]">Más popular</span>}
                      {pkg.popular && <span className="absolute -top-2.5 left-5 px-2.5 h-5 grid place-items-center rounded-full bg-emerald-400 text-emerald-950 text-[10px] font-bold uppercase tracking-[0.12em]">Mejor valor</span>}
                      <div className="flex items-center gap-4 min-w-0">
                        <div className={`w-11 h-11 rounded-2xl grid place-items-center shrink-0 border
                          ${isElite ? 'bg-yellow-400/10 border-yellow-400/25' : pkg.popular ? 'bg-emerald-400/10 border-emerald-400/25' : 'bg-purple-400/10 border-purple-400/20'}`}>
                          <Gem className={`w-5 h-5 ${isElite ? 'text-yellow-400' : pkg.popular ? 'text-emerald-300' : 'text-purple-300'}`} fill="currentColor" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-[16px] tracking-tight text-white vr-num">{pkg.gems.toLocaleString()} gemas</p>
                          <p className="text-[12.5px] text-zinc-500">{pkg.analyses}</p>
                          {savings && <p className="text-[11.5px] text-emerald-400 font-medium mt-0.5">{savings}</p>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className={`text-[22px] font-semibold tracking-tight vr-num ${isElite ? 'text-yellow-300' : 'text-white'}`}>${pkg.price}</p>
                        <p className="vr-mono text-[10px] text-zinc-600">USD</p>
                      </div>
                    </button>
                  );
                  return isElite
                    ? <div key={pkg.id} className="elite-shimmer-border !mt-5">{inner}</div>
                    : <div key={pkg.id} className={pkg.popular ? '!mt-5' : ''}>{inner}</div>;
                })}
              </div>

              <div className="flex items-center justify-center gap-2 text-zinc-600 text-[11.5px] mb-5">
                <Lock className="w-3 h-3" />
                <span>Pago seguro · Las gemas no vencen · Sin suscripción</span>
              </div>

              {gemError && <p className="text-red-400 text-[13px] font-medium text-center mb-4">{gemError}</p>}

              <SupportContact />
            </div>
          </div>
        </div>
      )}

      {/* ── HEADER ── */}
      <header className="sticky top-0 z-40 px-3 sm:px-6" style={{ paddingTop: 'max(env(safe-area-inset-top), 12px)' }}>
        <div className="vr-bar max-w-6xl mx-auto h-14 pl-2.5 pr-2 rounded-full flex items-center justify-between">
          <button className="flex items-center gap-2.5 pl-1 pr-3 h-10 rounded-full hover:bg-white/[0.04] transition-colors" onClick={() => window.location.reload()}>
            <img src={logo} alt="VIRAX" className="w-8 h-8 object-contain" />
            <img src={wordmark} alt="VIRAX" className="h-[18px] w-auto object-contain opacity-95" />
          </button>

          <div className="flex items-center gap-1.5">
            {step === 'results' && (
              <button onClick={() => window.location.reload()} className="vr-btn vr-btn-ghost !h-10 !px-3.5 !text-[13px]">
                <RotateCcw className="w-3.5 h-3.5" /><span className="hidden sm:inline">Nuevo test</span>
              </button>
            )}

            <button
              onClick={() => setShowGemStore(true)}
              className="group flex items-center gap-2 h-10 pl-3 pr-1 rounded-full bg-emerald-400/[0.08] border border-emerald-400/20 hover:border-emerald-400/40 hover:bg-emerald-400/[0.12] transition-all"
              title="Recargar gemas"
            >
              <Gem className="w-3.5 h-3.5 text-emerald-400" fill="currentColor" />
              <span className="vr-num text-[14px] font-semibold text-emerald-100 tracking-tight min-w-[1ch]">{gems ?? '—'}</span>
              <span className="w-8 h-8 rounded-full bg-emerald-400/15 grid place-items-center group-hover:bg-emerald-400 group-hover:text-emerald-950 text-emerald-300 transition-colors">
                <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
              </span>
            </button>

            <div className="relative">
              <button
                onClick={() => setMenuOpen(o => !o)}
                className="w-10 h-10 rounded-full grid place-items-center border border-white/10 bg-white/[0.04] hover:border-white/20 transition-colors overflow-hidden"
                aria-label="Cuenta"
              >
                {avatarUrl
                  ? <img src={avatarUrl} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                  : <span className="text-[13px] font-semibold text-zinc-300">{initial}</span>}
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="vr-bar vr-pop absolute right-0 top-12 z-50 w-64 rounded-[20px] p-1.5">
                    <div className="px-3 py-3">
                      {firstName && <p className="text-[14px] font-semibold text-white truncate">{meta.full_name || firstName}</p>}
                      <p className="text-[12.5px] text-zinc-500 truncate">{session.user.email}</p>
                    </div>
                    <div className="h-px bg-white/[0.06] mx-2" />
                    <button
                      onClick={() => { setMenuOpen(false); setShowGemStore(true); }}
                      className="w-full flex items-center gap-3 px-3 h-10 rounded-xl text-[13.5px] text-zinc-300 hover:bg-white/[0.05] transition-colors mt-1"
                    >
                      <Gem className="w-4 h-4 text-emerald-400" /> Recargar gemas
                    </button>
                    <button
                      onClick={() => { setMenuOpen(false); handleLogout(); }}
                      className="w-full flex items-center gap-3 px-3 h-10 rounded-xl text-[13.5px] text-zinc-300 hover:bg-red-500/10 hover:text-red-300 transition-colors"
                    >
                      <LogOut className="w-4 h-4" /> Cerrar sesión
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-8 pb-20">

        {/* ── HOME / UPLOAD ── */}
        {step === 'upload' && (
          <div>
            <section className="text-center pt-6 md:pt-14 pb-10 md:pb-14">
              <div className="vr-rise inline-flex items-center gap-2 h-8 pl-1.5 pr-3.5 rounded-full border border-white/10 bg-white/[0.03] backdrop-blur text-[12.5px] text-zinc-400">
                <span className="h-5 px-2 rounded-full bg-emerald-400/15 text-emerald-300 vr-mono text-[10px] uppercase tracking-[0.14em] grid place-items-center">IA</span>
                {firstName ? <>Hola, <span className="text-zinc-200">{firstName}</span></> : 'Integrada con IA'}
              </div>

              <h1
                className="vr-rise mt-6 text-[clamp(1.9rem,6.4vw,4.5rem)] font-semibold tracking-[-0.045em] leading-[1.04]"
                style={{ '--d': 1 }}
              >
                <span className="vr-grad-ink">Sabé por qué tu video</span>
                <br />
                <InlineRotatingWord words={['va a explotar', 'se va a estancar', 'necesita un cambio']} />
              </h1>

              <p className="vr-rise mt-5 text-zinc-400 text-[15px] md:text-lg max-w-xl mx-auto leading-relaxed" style={{ '--d': 2 }}>
                La IA analiza tu video y te dice exactamente qué está funcionando <span className="text-zinc-600">y qué te está frenando.</span>
              </p>
            </section>

            {/* Bento */}
            <section className="grid grid-cols-1 md:grid-cols-5 gap-3 md:gap-4 max-w-5xl mx-auto">
              <label
                onPointerMove={trackSpotlight}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => { e.preventDefault(); setIsDragging(false); handleVideoFile(e.dataTransfer.files?.[0]); }}
                data-drag={isDragging}
                className="vr-card vr-spot vr-drop vr-rise group md:col-span-3 md:row-span-2 rounded-[32px] min-h-[320px] md:min-h-[400px] p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors"
                style={{ '--d': 3 }}
              >
                <div className="relative mb-7">
                  <div className="absolute -inset-4 rounded-full bg-emerald-400/25 blur-2xl opacity-40 group-hover:opacity-100 transition-opacity duration-700" />
                  <div className="relative w-[72px] h-[72px] rounded-[24px] grid place-items-center bg-gradient-to-b from-white/[0.12] to-white/[0.02] border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.15)]">
                    <Upload className="w-7 h-7 text-emerald-300 transition-transform duration-500 group-hover:-translate-y-1" />
                  </div>
                </div>
                <p className="text-[26px] md:text-[30px] font-semibold tracking-[-0.03em]">Cargar video</p>
                <p className="text-[14px] text-zinc-500 mt-2">
                  <span className="hidden md:inline">Arrastralo acá o hacé clic para elegirlo</span>
                  <span className="md:hidden">Tocá para elegir un video</span>
                </p>
                <div className="mt-8 flex items-center gap-2">
                  <span className="vr-eyebrow h-6 px-2.5 rounded-full border border-white/10 grid place-items-center">Fase 1</span>
                  <span className="text-[12.5px] text-zinc-400">Corregí tu video</span>
                </div>
                <div className="absolute bottom-5 right-6 hidden sm:flex items-center gap-1.5 vr-mono text-[10.5px] text-zinc-600">
                  <Gem className="w-3 h-3" /> 100 / análisis
                </div>
                <input
                  type="file"
                  className="hidden"
                  accept="video/*"
                  onChange={(e) => handleVideoFile(e.target.files[0])}
                />
              </label>

              <button
                onClick={() => setStep('ideas_chat')}
                onPointerMove={trackSpotlight}
                className="vr-card vr-spot gold vr-rise group md:col-span-2 rounded-[28px] p-6 text-left flex flex-col justify-between min-h-[180px] hover:border-yellow-400/20 transition-colors"
                style={{ '--d': 4 }}
              >
                <div className="flex items-start justify-between w-full">
                  <div className="w-11 h-11 rounded-2xl bg-yellow-400/10 border border-yellow-400/25 grid place-items-center">
                    <Sparkles className="w-5 h-5 text-yellow-300" />
                  </div>
                  <span className="vr-gold-badge h-5 px-2.5 rounded-full grid place-items-center text-[10px] font-bold uppercase tracking-[0.14em] shadow-[0_0_16px_rgba(251,191,36,0.35)]">
                    Nuevo
                  </span>
                </div>
                <div className="flex items-end justify-between gap-3 mt-6">
                  <div>
                    <p className="text-[19px] font-semibold tracking-tight text-white">Empieza a imaginar</p>
                    <p className="text-[13.5px] text-zinc-500 mt-1">Crea tus ideas antes de publicar</p>
                  </div>
                  <span className="w-9 h-9 rounded-full border border-white/10 grid place-items-center text-zinc-500 group-hover:text-yellow-300 group-hover:border-yellow-400/30 group-hover:translate-x-0.5 transition-all shrink-0">
                    <ArrowUpRight className="w-4 h-4" />
                  </span>
                </div>
              </button>

              <button
                onClick={() => setShowGemStore(true)}
                onPointerMove={trackSpotlight}
                className="vr-card vr-spot vr-rise group md:col-span-2 rounded-[28px] p-6 text-left flex flex-col justify-between min-h-[180px] hover:border-emerald-400/20 transition-colors"
                style={{ '--d': 5 }}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="vr-eyebrow">Tu saldo</span>
                  <span className="text-[12.5px] text-zinc-500 group-hover:text-emerald-300 transition-colors flex items-center gap-1">
                    Recargar <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
                <div className="mt-6">
                  <div className="flex items-baseline gap-2.5">
                    <Gem className="w-5 h-5 text-emerald-400 self-center" fill="currentColor" />
                    <span className="vr-num text-[40px] leading-none font-semibold tracking-[-0.04em]">{gems ?? '—'}</span>
                    <span className="text-[13px] text-zinc-500">gemas</span>
                  </div>
                  {analysesLeft != null && (
                    <div className="mt-4">
                      <div className="h-1 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.6)] transition-all duration-1000"
                          style={{ width: `${Math.min(100, (analysesLeft / 10) * 100)}%` }}
                        />
                      </div>
                      <p className="text-[12px] text-zinc-500 mt-2">
                        {analysesLeft === 1 ? 'Alcanza para 1 análisis' : `Alcanza para ${analysesLeft} análisis`}
                      </p>
                    </div>
                  )}
                </div>
              </button>
            </section>

            {/* Cómo funciona */}
            <section className="max-w-5xl mx-auto mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-4">
              {[
                { n: '01', t: 'Subí tu video', d: 'La IA lo mira completo, cuadro a cuadro.' },
                { n: '02', t: 'Calibrá el análisis', d: 'Plataforma, tamaño de cuenta y nicho.' },
                { n: '03', t: 'Recibí la devolución', d: 'Y profundizá con el analista en el chat.' },
              ].map((s, i) => (
                <div key={s.n} className="vr-rise rounded-[22px] border border-white/[0.06] bg-white/[0.015] px-5 py-4 flex items-start gap-4" style={{ '--d': 6 + i }}>
                  <span className="vr-mono text-[11px] text-emerald-400/80 pt-0.5">{s.n}</span>
                  <div>
                    <p className="text-[14px] font-medium text-zinc-200">{s.t}</p>
                    <p className="text-[12.5px] text-zinc-500 mt-0.5">{s.d}</p>
                  </div>
                </div>
              ))}
            </section>

            {/* Historial */}
            {history.length > 0 && (
              <section className="max-w-5xl mx-auto mt-16 vr-rise" style={{ '--d': 8 }}>
                <div className="flex items-end justify-between mb-5 px-1">
                  <div>
                    <p className="vr-eyebrow mb-1.5">Historial</p>
                    <h2 className="text-[20px] font-semibold tracking-tight">Análisis anteriores</h2>
                  </div>
                  <span className="vr-mono text-[11px] text-zinc-600">{history.length}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      onPointerMove={trackSpotlight}
                      onClick={() => {
                        setAiResult(item.analysis_data);
                        setCurrentHistoryId(item.id);
                        setAnalysisMode(item.mode);
                        setCompletedSteps([]);
                        setChatMessages(
                          item.chat_messages?.length > 0
                            ? item.chat_messages
                            : [{ role: 'bot', text: `Análisis cargado: ${item.analysis_data.industria || 'contenido'}.` }]
                        );
                        setStep('results');
                      }}
                      className="vr-card vr-spot group flex items-center gap-4 p-4 rounded-[22px] text-left hover:border-white/15 transition-colors"
                    >
                      <div className={`w-10 h-10 rounded-[14px] grid place-items-center shrink-0 border
                        ${item.mode === 'video' ? 'bg-purple-500/10 border-purple-400/20 text-purple-300' : 'bg-indigo-500/10 border-indigo-400/20 text-indigo-300'}`}>
                        {item.mode === 'video' ? <Film className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[14px] font-medium text-zinc-200 group-hover:text-white truncate transition-colors">{item.title}</p>
                        <p className="vr-mono text-[10.5px] text-zinc-600 mt-0.5 uppercase">
                          {new Date(item.created_at).toLocaleDateString('es-AR', { day: '2-digit', month: 'short' })}
                        </p>
                      </div>
                      <ArrowUpRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all shrink-0" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            <footer className="mt-16 pt-8 border-t border-white/[0.05] max-w-5xl mx-auto">
              <SupportContact />
            </footer>
          </div>
        )}

        {/* ── IDEAS CHAT ── */}
        {step === 'ideas_chat' && (
          <ChatScreen
            supabase={supabase}
            userIcon={logo}
            onBack={() => setStep('upload')}
            onBeforeSend={() => deductGems(25, 'ideas:chat')}
            gems={gems}
          />
        )}

        {/* ── CONFIGURACIÓN ── */}
        {step === 'platform_select' && (
          <div className="max-w-4xl mx-auto vr-rise">
            <Stepper current={0} />
            <div className="text-center mb-10">
              <h2 className="text-[30px] md:text-[40px] font-semibold tracking-[-0.04em] leading-tight vr-grad-ink">Configurá el análisis</h2>
              <p className="text-zinc-500 mt-3 text-[15px]">El algoritmo se calibra según tu plataforma y tamaño de cuenta.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-6 md:gap-8 items-start">
              {/* Preview del video */}
              {pendingVideoUrl && (
                <div className="hidden md:block sticky top-28">
                  <div className="relative aspect-[9/16] rounded-[26px] overflow-hidden border border-white/10 bg-black shadow-[0_30px_80px_-30px_rgba(16,185,129,0.25)]">
                    <video src={pendingVideoUrl} className="w-full h-full object-cover" muted autoPlay loop playsInline />
                    <div className="absolute inset-x-0 bottom-0 p-3 bg-gradient-to-t from-black/80 to-transparent">
                      <p className="text-[11.5px] text-zinc-300 truncate">{pendingVideoFile?.name}</p>
                    </div>
                  </div>
                </div>
              )}

              <div className={`vr-card rounded-[28px] p-5 sm:p-7 space-y-8 ${pendingVideoUrl ? '' : 'md:col-span-2'}`}>
                {/* Plataforma */}
                <div>
                  <p className="vr-eyebrow mb-3">Plataforma objetivo</p>
                  <div className="grid grid-cols-3 gap-2.5">
                    {PLATFORM_OPTIONS.map((p) => (
                      <button
                        key={p.id}
                        onClick={() => setSelectedPlatform(p.id)}
                        aria-pressed={selectedPlatform === p.id}
                        className="vr-opt flex flex-col items-start gap-3 p-3.5 sm:p-4"
                      >
                        <div className="flex items-start justify-between w-full">
                          <span className={`w-9 h-9 rounded-xl bg-gradient-to-b border grid place-items-center vr-mono text-[11px] font-semibold ${p.tint}`}>{p.mono}</span>
                          <span className="vr-check"><Check className="w-2.5 h-2.5" strokeWidth={3.5} /></span>
                        </div>
                        <div>
                          <p className="text-[14px] font-semibold text-white leading-tight">{p.name}</p>
                          <p className="text-[12px] text-zinc-500">{p.sub}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Seguidores */}
                <div>
                  <p className="vr-eyebrow mb-3">Tamaño de cuenta</p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {FOLLOWER_OPTIONS.map((r) => (
                      <button
                        key={r.id}
                        onClick={() => setSelectedFollowerRange(r.id)}
                        aria-pressed={selectedFollowerRange === r.id}
                        className="vr-opt flex items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <div>
                          <p className="vr-num text-[15px] font-semibold text-white tracking-tight">{r.range}</p>
                          <p className="text-[12px] text-zinc-500">{r.label}</p>
                        </div>
                        <div className="flex items-end gap-[3px] h-4">
                          {[1, 2, 3, 4].map((b) => (
                            <span
                              key={b}
                              className={`w-[3px] rounded-full transition-colors duration-300 ${b <= r.level
                                ? (selectedFollowerRange === r.id ? 'bg-emerald-300' : 'bg-zinc-500')
                                : 'bg-white/10'}`}
                              style={{ height: `${b * 25}%` }}
                            />
                          ))}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Nicho */}
                <div>
                  <p className="vr-eyebrow mb-3">Tipo de contenido</p>
                  <div className="flex flex-wrap gap-2">
                    {NICHO_OPTIONS.map((n) => (
                      <button
                        key={n.id}
                        onClick={() => setSelectedNicho(n.id)}
                        aria-pressed={selectedNicho === n.id}
                        className="vr-opt !rounded-full flex items-center gap-2 h-10 pl-3 pr-4 text-[13.5px] font-medium text-zinc-300"
                      >
                        <span className="vr-check !w-4 !h-4"><Check className="w-2.5 h-2.5" strokeWidth={3.5} /></span>
                        {n.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pt-6 border-t border-white/[0.06]">
                  <button
                    onClick={() => { setStep('upload'); setPendingVideoUrl(null); setSelectedPlatform(null); setSelectedFollowerRange(null); }}
                    className="vr-btn vr-btn-ghost !px-4"
                  >
                    <ArrowLeft className="w-4 h-4" /> Volver
                  </button>
                  <button
                    disabled={!selectedPlatform || !selectedFollowerRange}
                    onClick={() => {
                      if (analysisMode === 'video' && pendingVideoFile) {
                        runNicheSuggestion(pendingVideoFile, selectedPlatform);
                      } else {
                        runScriptAnalysis(selectedPlatform, selectedFollowerRange);
                      }
                    }}
                    className="vr-btn vr-btn-primary"
                  >
                    Iniciar análisis <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── VALIDACIÓN DE NICHO ── */}
        {step === 'validation' && (
          <div className="max-w-xl mx-auto vr-rise">
            <Stepper current={1} />
            <div className="text-center mb-8">
              <h2 className="text-[30px] md:text-[40px] font-semibold tracking-[-0.04em] leading-tight vr-grad-ink">Confirmá el nicho</h2>
              <p className="text-zinc-500 mt-3 text-[15px]">
                {nichoSugerido ? 'Esto es lo que detectamos — corregilo si hace falta.' : 'No pudimos sugerir un nicho, escribilo vos.'}
              </p>
            </div>

            <div className="vr-card rounded-[28px] p-5 sm:p-7">
              <div className="vr-field p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="vr-eyebrow !text-emerald-400/80">{nichoSugerido ? 'Detectado por IA' : 'Tu nicho'}</span>
                </div>
                <textarea
                  rows={2}
                  value={nichoSugerido}
                  onChange={(e) => setNichoSugerido(e.target.value)}
                  placeholder="Ej. Estética facial, comida rápida, fitness..."
                  className="text-[18px] font-medium resize-none leading-snug"
                />
              </div>

              <div className="flex items-center justify-between gap-3 mt-6">
                <button onClick={() => setStep('upload')} className="vr-btn vr-btn-ghost !px-4">
                  <ArrowLeft className="w-4 h-4" /> Volver
                </button>
                <button
                  disabled={!nichoSugerido.trim()}
                  onClick={() => runDeepAnalysis(pendingVideoFile, selectedPlatform, nichoSugerido.trim())}
                  className="vr-btn vr-btn-primary"
                >
                  Confirmar y analizar
                  <span className="flex items-center gap-1 pl-2 ml-0.5 border-l border-emerald-950/20 vr-num text-[12.5px]">
                    <Gem className="w-3 h-3" fill="currentColor" />100
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── SCRIPT INPUT ── */}
        {step === 'script_input' && (
          <div className="max-w-2xl mx-auto vr-rise">
            <div className="vr-card rounded-[28px] p-6 sm:p-10">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-500/10 border border-indigo-400/20 grid place-items-center">
                  <BrainCircuit className="w-5 h-5 text-indigo-300" />
                </div>
                <h2 className="text-[24px] font-semibold tracking-tight">Laboratorio de guiones</h2>
              </div>
              <p className="text-zinc-500 mb-6 text-[15px]">Pegá aquí los primeros segundos de tu diálogo o el concepto general del video.</p>
              <div className="vr-field p-4 mb-6">
                <textarea
                  value={scriptText}
                  onChange={(e) => setScriptText(e.target.value)}
                  placeholder="Ej: '¿Sabías que el 90% de los agentes inmobiliarios cometen este error...'"
                  className="h-56 resize-none text-[15px] leading-relaxed"
                />
              </div>
              <div className="flex justify-between items-center">
                <button onClick={() => setStep('upload')} className="vr-btn vr-btn-ghost !px-4"><ArrowLeft className="w-4 h-4" /> Volver</button>
                <button
                  onClick={() => { setAnalysisMode('script'); setStep('platform_select'); }}
                  disabled={!scriptText.trim()}
                  className="vr-btn vr-btn-primary"
                >
                  Elegir plataforma <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── ANALIZANDO ── */}
        {step === 'analyzing' && (
          <div className="min-h-[72vh] flex flex-col items-center justify-center vr-rise">
            {analysisMode === 'video' && videoPreviewUrl ? (
              <div className="relative w-[190px] sm:w-[220px] aspect-[9/16] rounded-[28px] overflow-hidden border border-white/10 bg-black shadow-[0_40px_120px_-30px_rgba(16,185,129,0.45)]">
                <video src={videoPreviewUrl} className="w-full h-full object-cover opacity-55 saturate-50" muted autoPlay loop playsInline />
                <div className="absolute inset-0 bg-gradient-to-b from-emerald-950/30 via-transparent to-black/80" />
                <div className="vr-scan" />
                <span className="vr-corner top-3 left-3 border-t-2 border-l-2 rounded-tl-lg" />
                <span className="vr-corner top-3 right-3 border-t-2 border-r-2 rounded-tr-lg" />
                <span className="vr-corner bottom-3 left-3 border-b-2 border-l-2 rounded-bl-lg" />
                <span className="vr-corner bottom-3 right-3 border-b-2 border-r-2 rounded-br-lg" />
              </div>
            ) : (
              <div className="relative w-40 h-40">
                <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                  <circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="3" />
                  <circle
                    cx="50" cy="50" r="44" fill="none" stroke="url(#vrRing)" strokeWidth="3" strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 44}
                    strokeDashoffset={2 * Math.PI * 44 * (1 - analysisProgress / 100)}
                    style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.22,1,0.36,1)' }}
                  />
                  <defs>
                    <linearGradient id="vrRing" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#6ee7b7" />
                      <stop offset="100%" stopColor="#059669" />
                    </linearGradient>
                  </defs>
                </svg>
                <div className="absolute inset-0 grid place-items-center">
                  <BrainCircuit className="w-8 h-8 text-emerald-300" />
                </div>
              </div>
            )}

            <div className="mt-10 w-full max-w-xs text-center">
              <div className="flex items-baseline justify-center gap-1">
                <span className="vr-num text-[56px] font-semibold tracking-[-0.05em] leading-none">{analysisProgress}</span>
                <span className="text-[20px] text-zinc-500 font-medium">%</span>
              </div>
              <div className="mt-5 h-[3px] rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-600 via-emerald-400 to-emerald-200 shadow-[0_0_16px_rgba(52,211,153,0.8)]"
                  style={{ width: `${analysisProgress}%`, transition: 'width 0.8s cubic-bezier(0.22,1,0.36,1)' }}
                />
              </div>
              <p className="mt-5 text-[14px] font-medium text-emerald-300">{statusText}</p>
              <p className="mt-6 text-[12px] leading-relaxed vr-status-shimmer">
                Virax puede tardar entre 1 y 2 minutos en el análisis, dependiendo de tu calidad de WIFI o video.
              </p>
            </div>
          </div>
        )}

        {/* ── RESULTADOS ── */}
        {step === 'results' && aiResult && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-8">
            <aside className="lg:col-span-4 space-y-3 lg:sticky lg:top-24 self-start vr-rise">
              {analysisMode === 'video' ? (
                <ShinyCard
                  tilt={tilt}
                  className="rounded-[30px] overflow-hidden border border-white/10 bg-black aspect-[9/16] max-w-[340px] mx-auto lg:max-w-none shadow-[0_40px_100px_-40px_rgba(16,185,129,0.35)]"
                >
                  {videoPreviewUrl ? (
                    <video src={videoPreviewUrl} className="w-full h-full object-cover" controls autoPlay loop muted playsInline />
                  ) : (
                    <div className="w-full h-full grid place-items-center bg-gradient-to-b from-white/[0.03] to-transparent">
                      <div className="text-center">
                        <Film className="w-7 h-7 text-zinc-700 mx-auto mb-3" />
                        <p className="text-[12.5px] text-zinc-600">Vista previa no disponible</p>
                      </div>
                    </div>
                  )}
                </ShinyCard>
              ) : (
                <ShinyCard tilt={tilt} className="vr-card rounded-[30px] p-8 aspect-[9/16] flex flex-col">
                  <div className="flex items-center gap-2 mb-4 text-indigo-300">
                    <FileText className="w-4 h-4" />
                    <span className="vr-eyebrow !text-indigo-300">Guion escaneado</span>
                  </div>
                  <p className="text-zinc-300 text-[14px] leading-relaxed overflow-y-auto custom-scrollbar flex-1">"{scriptText}"</p>
                </ShinyCard>
              )}

              {/* Meta */}
              <div className="vr-card rounded-[22px] p-4">
                <p className="vr-eyebrow mb-3">Contexto</p>
                <div className="flex flex-wrap gap-1.5">
                  {aiResult.industria && (
                    <span className="h-7 px-3 rounded-full grid place-items-center text-[12px] font-medium bg-purple-500/10 border border-purple-400/20 text-purple-200">
                      {aiResult.industria}
                    </span>
                  )}
                  {aiResult.platform && (
                    <span className="h-7 px-3 rounded-full grid place-items-center text-[12px] font-medium bg-white/[0.04] border border-white/10 text-zinc-300">
                      {platformLabel(aiResult.platform)}
                    </span>
                  )}
                  {aiResult.objetivo && (
                    <span className="h-7 px-3 rounded-full grid place-items-center text-[12px] font-medium bg-emerald-500/10 border border-emerald-400/20 text-emerald-200 capitalize">
                      {aiResult.objetivo}
                    </span>
                  )}
                </div>
              </div>

              {/* Pregunta rápida */}
              {!showChat && (
                <div>
                  {countWords(userInput) > 800 && (
                    <p className={`vr-mono text-[10.5px] mb-2 text-right ${countWords(userInput) >= CHAT_WORD_LIMIT ? 'text-red-400' : 'text-yellow-500'}`}>
                      {countWords(userInput)}/{CHAT_WORD_LIMIT} palabras
                    </p>
                  )}
                  <div className="vr-field !rounded-full flex items-center gap-2 pl-4 pr-1.5 h-[52px]">
                    <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
                    <input
                      type="text"
                      value={userInput}
                      onChange={(e) => {
                        if (countWords(e.target.value) <= CHAT_WORD_LIMIT) setUserInput(e.target.value);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && sendFromQuickAsk()}
                      placeholder={chatLimitReached ? 'Límite de consultas alcanzado' : countWords(userInput) >= CHAT_WORD_LIMIT ? 'Límite alcanzado...' : 'Preguntale algo a VIRAX...'}
                      disabled={chatLimitReached}
                      className="text-[14px] py-2"
                    />
                    <button
                      onClick={sendFromQuickAsk}
                      disabled={isTyping || !userInput.trim() || chatLimitReached}
                      className="w-10 h-10 rounded-full grid place-items-center bg-emerald-400 text-emerald-950 disabled:bg-white/[0.06] disabled:text-zinc-600 transition-all active:scale-90 shrink-0"
                      aria-label="Enviar"
                    >
                      <ArrowUp className="w-4 h-4" strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              )}
            </aside>

            <div className="lg:col-span-8 space-y-5">
              {/* Devolución */}
              <section className="vr-card rounded-[30px] p-6 sm:p-8 md:p-10 vr-rise" style={{ '--d': 1 }}>
                <div className="flex items-start justify-between gap-4 pb-6 mb-7 border-b border-white/[0.06]">
                  <div className="flex items-center gap-3.5">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-400/10 border border-emerald-400/20 grid place-items-center shadow-[0_0_24px_-6px_rgba(52,211,153,0.5)]">
                      <Target className="w-5 h-5 text-emerald-300" />
                    </div>
                    <div>
                      <p className="vr-eyebrow mb-1">Diagnóstico</p>
                      <h2 className="text-[22px] font-semibold tracking-[-0.03em] leading-none">Devolución</h2>
                    </div>
                  </div>
                  {aiResult.reviewText && <CopyButton text={aiResult.reviewText} />}
                </div>
                <div className="text-[15px] leading-[1.75] text-zinc-400">
                  {renderBotText(aiResult.reviewText)}
                </div>
              </section>

              {/* Chat */}
              {!showChat ? (
                <button
                  onClick={() => setShowChat(true)}
                  onPointerMove={trackSpotlight}
                  className="vr-card vr-spot vr-rise group w-full flex items-center gap-4 p-5 sm:p-6 rounded-[26px] text-left hover:border-emerald-400/20 transition-colors"
                  style={{ '--d': 2 }}
                >
                  <div className="relative w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 grid place-items-center shrink-0">
                    <img src={logo} alt="" className="w-7 h-7 object-contain" />
                    <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#0b0b0d]" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[16px] font-semibold tracking-tight text-white">Consultoría técnica de visión</p>
                    <p className="text-[13px] text-zinc-500 mt-0.5">Profundizá en cualquier punto de la devolución.</p>
                  </div>
                  <span className="w-10 h-10 rounded-full border border-white/10 grid place-items-center text-zinc-500 group-hover:bg-emerald-400 group-hover:text-emerald-950 group-hover:border-emerald-400 transition-all shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </span>
                </button>
              ) : (
                <section className="vr-card vr-rise rounded-[30px] overflow-hidden flex flex-col h-[620px] max-h-[80vh]">
                  <div className="px-5 h-16 border-b border-white/[0.06] flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="relative w-9 h-9 rounded-xl bg-white/[0.04] border border-white/10 grid place-items-center">
                        <img src={logo} alt="VIRAX" className="w-6 h-6 object-contain" />
                        <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#0b0b0d] animate-pulse" />
                      </div>
                      <div>
                        <p className="text-[14px] font-semibold text-white leading-tight">VIRAX</p>
                        <p className="text-[11.5px] text-zinc-500">Analista Vision REDxax</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="vr-mono text-[10.5px] text-zinc-600 vr-num">{Math.min(chatMessages.length, CHAT_MESSAGE_LIMIT)}/{CHAT_MESSAGE_LIMIT}</span>
                      <button onClick={() => setShowChat(false)} className="vr-icon-btn" aria-label="Cerrar chat">
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto px-5 py-6 space-y-6 custom-scrollbar">
                    {chatMessages.map((msg, i) => (
                      msg.role === 'user' ? (
                        <div key={i} className="flex justify-end">
                          <div className="max-w-[82%] px-4 py-2.5 rounded-[20px] rounded-br-md bg-emerald-500/[0.12] border border-emerald-400/15 text-[14.5px] leading-relaxed text-emerald-50/90 whitespace-pre-wrap">
                            {msg.text}
                          </div>
                        </div>
                      ) : (
                        <div key={i} className="flex items-start gap-3">
                          <div className="w-7 h-7 rounded-full bg-white/[0.04] border border-white/[0.08] grid place-items-center shrink-0 overflow-hidden">
                            <img src={logo} alt="VIRAX" className="w-[18px] h-[18px] object-contain" />
                          </div>
                          <div className="flex-1 min-w-0 flex flex-col gap-1">
                            <div className="text-[14.5px] leading-[1.7] text-zinc-300 pt-0.5">
                              {renderBotText(msg.text, { compact: true })}
                            </div>
                            <div className="-ml-2.5"><CopyButton text={msg.text} /></div>
                          </div>
                        </div>
                      )
                    ))}

                    {isTyping && <TypingIndicator logo={logo} />}
                    <div ref={chatEndRef} />
                  </div>

                  <div className="p-3 sm:p-4 border-t border-white/[0.06] shrink-0">
                    {chatLimitReached ? (
                      <div className="flex items-center justify-center gap-2 h-[52px] rounded-full bg-white/[0.03] border border-white/[0.07]">
                        <Lock className="w-3.5 h-3.5 text-zinc-500" />
                        <p className="text-[13px] text-zinc-500">Límite de consultas alcanzado</p>
                      </div>
                    ) : (
                      <div className="vr-field !rounded-full flex items-center gap-2 pl-5 pr-1.5 h-[52px]">
                        <input
                          type="text"
                          value={userInput}
                          onChange={(e) => setUserInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && !chatLimitReached && sendMessage()}
                          placeholder="Escribí tu consulta..."
                          className="text-[14.5px] py-2"
                          autoFocus
                        />
                        <button
                          onClick={sendMessage}
                          disabled={isTyping || !userInput.trim()}
                          className="w-10 h-10 rounded-full grid place-items-center bg-emerald-400 text-emerald-950 disabled:bg-white/[0.06] disabled:text-zinc-600 transition-all active:scale-90 shrink-0"
                          aria-label="Enviar"
                        >
                          <ArrowUp className="w-4 h-4" strokeWidth={2.5} />
                        </button>
                      </div>
                    )}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
