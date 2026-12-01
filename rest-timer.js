// rest-timer.js — contagem regressiva de descanso entre séries, com alerta sonoro/vibração
import { db } from './db.js';
import { toast } from './toast.js';

export const REST_KEY = 'restSeconds';
export const REST_DEFAULT = 120;
export const REST_OPCOES = [60, 90, 120, 150, 180, 240, 300];
const PASSO_AJUSTE = 30;   // segundos por toque em +/−
const MIN_REST = 10;

let rest = null;           // { endsAt: ms, totalMs }
let interval = null;
let bar = null;
let onChange = null;       // callback para persistir (sessão ativa)
let audioCtx = null;

/* ------------------------------------------------------------------ */
/*  Preferência                                                        */
/* ------------------------------------------------------------------ */

export async function getRestSeconds() {
  try {
    const row = await db.getById('settings', REST_KEY);
    const v = Number(row?.value);
    return Number.isFinite(v) && v >= MIN_REST ? v : REST_DEFAULT;
  } catch {
    return REST_DEFAULT;
  }
}

export async function setRestSeconds(sec) {
  await db.put('settings', { key: REST_KEY, value: Math.max(MIN_REST, Math.round(sec)) });
}

export function formatRest(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------ */
/*  Áudio (precisa ser destravado por um gesto do usuário no iOS)       */
/* ------------------------------------------------------------------ */

export function unlockAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* sem áudio */ }
}

function beep() {
  if (!audioCtx) return;
  try {
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t0 = audioCtx.currentTime + 0.02;
    // 3 bipes curtos + 1 longo e mais agudo
    const notas = [[0, 0.15, 880], [0.3, 0.15, 880], [0.6, 0.15, 880], [0.9, 0.45, 1320]];
    for (const [start, dur, freq] of notas) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + start);
      gain.gain.exponentialRampToValueAtTime(0.35, t0 + start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t0 + start);
      osc.stop(t0 + start + dur + 0.02);
    }
  } catch (err) {
    console.warn('[rest] beep', err);
  }
}

function alertar() {
  beep();
  try { navigator.vibrate?.([250, 120, 250, 120, 500]); } catch {}
  toast('Descanso acabou — bora para a próxima série!', { type: 'success', timeout: 4000 });
}

/* ------------------------------------------------------------------ */
/*  UI (barra fixa acima da tab bar)                                   */
/* ------------------------------------------------------------------ */

function ensureBar() {
  if (bar) return bar;
  bar = document.createElement('div');
  bar.className = 'rest-bar';
  bar.setAttribute('role', 'timer');
  bar.setAttribute('aria-live', 'off');
  bar.innerHTML = `
    <div class="rest-bar__progress"><span data-rest-fill></span></div>
    <div class="rest-bar__row">
      <div class="min-w-0">
        <p class="rest-bar__label" data-rest-label>Descanso</p>
        <p class="rest-bar__time tabular-nums" data-rest-time>2:00</p>
      </div>
      <div class="rest-bar__actions">
        <button class="btn btn-secondary text-sm px-3" type="button" data-rest-minus>−30s</button>
        <button class="btn btn-secondary text-sm px-3" type="button" data-rest-plus>+30s</button>
        <button class="btn btn-primary text-sm px-3" type="button" data-rest-skip>Pular</button>
      </div>
    </div>
  `;
  bar.addEventListener('click', (e) => {
    unlockAudio();
    if (e.target.closest('[data-rest-plus]')) ajustar(+PASSO_AJUSTE);
    else if (e.target.closest('[data-rest-minus]')) ajustar(-PASSO_AJUSTE);
    else if (e.target.closest('[data-rest-skip]')) stopRest();
  });
  document.body.appendChild(bar);
  return bar;
}

function render() {
  if (!rest) {
    bar?.classList.remove('is-open', 'is-done');
    document.body.classList.remove('has-rest-bar');
    return;
  }
  const b = ensureBar();
  const restante = Math.max(0, rest.endsAt - Date.now());
  b.querySelector('[data-rest-time]').textContent = formatRest(restante / 1000);
  const pct = rest.totalMs ? (restante / rest.totalMs) * 100 : 0;
  b.querySelector('[data-rest-fill]').style.width = `${Math.min(100, pct).toFixed(1)}%`;
  b.classList.add('is-open');
  document.body.classList.add('has-rest-bar');
}

/* ------------------------------------------------------------------ */
/*  Controle                                                           */
/* ------------------------------------------------------------------ */

function tick() {
  if (!rest) return;
  if (Date.now() >= rest.endsAt) {
    finalizar();
    return;
  }
  render();
}

function finalizar() {
  clearInterval(interval);
  interval = null;
  rest = null;
  onChange?.(null);
  alertar();
  // mostra "acabou" por alguns segundos antes de recolher
  if (bar) {
    bar.classList.add('is-done');
    bar.querySelector('[data-rest-label]').textContent = 'Descanso concluído';
    bar.querySelector('[data-rest-time]').textContent = 'Próxima série!';
    bar.querySelector('[data-rest-fill]').style.width = '0%';
    setTimeout(() => { if (!rest) render(); }, 3500);
  }
}

function iniciarLoop() {
  clearInterval(interval);
  interval = setInterval(tick, 250);
  if (bar) {
    bar.classList.remove('is-done');
    bar.querySelector('[data-rest-label]').textContent = 'Descanso';
  }
  render();
}

/** Inicia (ou reinicia) o descanso. */
export async function startRest(seconds) {
  const sec = seconds ?? await getRestSeconds();
  rest = { endsAt: Date.now() + sec * 1000, totalMs: sec * 1000 };
  onChange?.({ ...rest });
  iniciarLoop();
}

function ajustar(deltaSec) {
  if (!rest) return;
  const restante = rest.endsAt - Date.now();
  const novo = Math.max(MIN_REST * 1000, restante + deltaSec * 1000);
  rest.endsAt = Date.now() + novo;
  rest.totalMs = Math.max(rest.totalMs + deltaSec * 1000, novo);
  onChange?.({ ...rest });
  render();
}

export function stopRest({ silent = true } = {}) {
  clearInterval(interval);
  interval = null;
  const had = !!rest;
  rest = null;
  if (had) onChange?.(null);
  if (!silent) alertar();
  render();
}

/** Restaura um descanso persistido (ex.: app reaberto no meio do descanso). */
export function restoreRest(saved) {
  if (!saved?.endsAt) return;
  if (saved.endsAt <= Date.now()) { onChange?.(null); return; }
  rest = { endsAt: saved.endsAt, totalMs: saved.totalMs || saved.endsAt - Date.now() };
  iniciarLoop();
}

export function isResting() { return !!rest; }

/** Callback chamado a cada mudança (para persistir junto com a sessão ativa). */
export function onRestChange(fn) { onChange = fn; }

// Ao voltar para o app (timers são congelados em segundo plano), verifica na hora
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && rest) tick();
});
