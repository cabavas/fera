// sessions.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, confirmDialog, openSheet, levelBadge } from './ui.js';
import { openExercisePicker } from './exercise-picker.js';
import { avaliarSessao, ajustarFamilias } from './program.js';
import { SERIES_ALVO, infoEscada } from './seed.js';
import { startRest, stopRest, restoreRest, onRestChange, unlockAudio } from './rest-timer.js';

const ACTIVE_KEY = 'activeSession';
const PERSIST_DEBOUNCE = 250;

let root = null;
let active = null;       // { id, workoutId, workoutNome, startedAt, currentIndex, entries[] }
let persistTimer = null;
let timers = new Map();  // exerciseId -> { running, elapsedMs, startedAt, timeoutId }
let durationInterval = null;

// Persiste o descanso junto com a sessão ativa (para retomar se o app fechar)
onRestChange((r) => {
  if (!active) return;
  active.rest = r;
  persistActive();
});

/* ------------------------------------------------------------------ */
/*  Início de sessão                                                   */
/* ------------------------------------------------------------------ */

function resetAllTimers() {
  for (const t of timers.values()) if (t.timeoutId) clearTimeout(t.timeoutId);
  timers.clear();
}

async function confirmDiscardIfActive() {
  if (!active) return true;
  const hasSets = active.entries.some(e => e.sets.length > 0);
  if (!hasSets) return true;
  return await confirmDialog(
    'Já existe uma sessão em andamento. Descartar e começar uma nova?',
    { confirmText: 'Começar nova', danger: true }
  );
}

export async function startSessionFromWorkout(workoutId) {
  if (!(await confirmDiscardIfActive())) return;

  const w = await db.getById('workouts', workoutId);
  if (!w) { toast('Treino não encontrado', { type: 'error' }); return; }

  await store.refresh('exercises');
  const exMap = new Map(store.get().exercises.map(e => [e.id, e]));

  const entries = (w.itens || []).map(it => {
    const ex = exMap.get(it.exerciseId);
    return {
      exerciseId: it.exerciseId,
      notes: '',
      sets: [],
      _metaSeries: it.metaSeries ?? null,
      _metaReps: it.metaReps ?? null,
      _metaMin: it.metaRepsMin ?? null,
      _familia: it.familia || null,
      _nome: ex?.nome || '(exercício)',
      _grupo: ex?.grupo || '',
      _tipo: ex?.tipo || 'reps',
    };
  });

  if (!entries.length) {
    toast('Este treino não tem exercícios', { type: 'error' });
    return;
  }

  resetAllTimers();
  active = {
    id: newId(),
    workoutId: w.id,
    workoutNome: w.nome,
    startedAt: new Date().toISOString(),
    currentIndex: 0,
    entries,
  };
  await persistActive(true);
  location.hash = '#/sessao';
}

export async function startEmptySession() {
  if (!(await confirmDiscardIfActive())) return;
  resetAllTimers();
  active = {
    id: newId(),
    workoutId: null,
    workoutNome: 'Treino avulso',
    startedAt: new Date().toISOString(),
    currentIndex: 0,
    entries: [],
  };
  await persistActive(true);
  location.hash = '#/sessao';
}

/* ------------------------------------------------------------------ */
/*  Persistência                                                       */
/* ------------------------------------------------------------------ */

async function persistActive(immediate = false) {
  if (!active) return;
  if (!immediate) {
    clearTimeout(persistTimer);
    persistTimer = setTimeout(() => persistActive(true), PERSIST_DEBOUNCE);
    return;
  }
  await db.put('settings', { key: ACTIVE_KEY, value: active });
}

async function clearActive() {
  stopRest();
  active = null;
  clearTimeout(persistTimer);
  resetAllTimers();
  stopDurationTicker();
  await db.del('settings', ACTIVE_KEY);
}

async function loadPersistedSession() {
  const row = await db.getById('settings', ACTIVE_KEY);
  return row?.value || null;
}

/* ------------------------------------------------------------------ */
/*  Prompt de retomada (chamado pelo router no boot)                   */
/* ------------------------------------------------------------------ */

export async function promptResumeIfAny() {
  if (location.hash.startsWith('#/sessao')) return;
  if (active) return;

  const persisted = await loadPersistedSession();
  if (!persisted || !persisted.entries?.length) {
    if (persisted) await db.del('settings', ACTIVE_KEY);
    return;
  }

  const startedAt = new Date(persisted.startedAt);
  const ago = Math.max(0, Math.round((Date.now() - startedAt.getTime()) / 60000));
  const agoTxt = ago < 1 ? 'há instantes' : `há ${ago} min`;

  const choice = await new Promise((resolve) => {
    let resolved = false;
    const finish = (v) => { if (!resolved) { resolved = true; resolve(v); } };
    const ctx = openSheet(`
      <div class="sheet__handle"></div>
      <div class="px-4 pt-3 pb-4">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Sessão em andamento</p>
        <h2 class="text-lg font-semibold mt-1">${escapeHtml(persisted.workoutNome || 'Treino')}</h2>
        <p class="text-sm text-muted mt-1">
          Iniciada ${agoTxt} · ${persisted.entries.length} exercício(s)
        </p>
        <div class="grid grid-cols-2 gap-2 mt-4">
          <button class="btn btn-secondary" type="button" data-discard>Descartar</button>
          <button class="btn btn-primary" type="button" data-resume>Retomar</button>
        </div>
      </div>
    `, { onClose: () => finish('dismiss') });

    ctx.el.querySelector('[data-resume]').addEventListener('click', () => {
      finish('resume'); ctx.close();
    });
    ctx.el.querySelector('[data-discard]').addEventListener('click', async () => {
      await db.del('settings', ACTIVE_KEY);
      finish('discard'); ctx.close();
    });
  });

  if (choice === 'resume') {
    active = persisted;
    resetAllTimers();
    location.hash = '#/sessao';
  }
}

/* ------------------------------------------------------------------ */
/*  Montagem da tela de sessão ativa                                   */
/* ------------------------------------------------------------------ */

export async function mountSession(section) {
  root = section;

  if (!active) {
    const persisted = await loadPersistedSession();
    if (!persisted) {
      toast('Nenhuma sessão ativa', { type: 'error' });
      location.hash = '#/treinar';
      return;
    }
    active = persisted;
  }

  await store.refresh('exercises');
  const exMap = new Map(store.get().exercises.map(e => [e.id, e]));
  for (const ent of active.entries) {
    const ex = exMap.get(ent.exerciseId);
    if (ex) {
      ent._nome = ex.nome;
      ent._grupo = ex.grupo;
      ent._tipo = ex.tipo;
    }
  }

  if (!section.dataset.ready) {
    section.innerHTML = `
      <header class="screen-header">
        <a href="#/treinar" class="text-xs text-muted" data-leave>← Sair da sessão</a>
        <div class="flex items-start justify-between gap-3 mt-1">
          <div class="min-w-0 flex-1">
            <p class="text-[11px] uppercase tracking-[0.18em] text-muted" data-workout-label>—</p>
            <h1 class="text-2xl font-semibold tracking-tight truncate" data-workout-name>—</h1>
          </div>
          <div class="text-right shrink-0">
            <p class="text-[11px] uppercase tracking-[0.14em] text-muted">Duração</p>
            <p class="text-sm font-semibold tabular-nums" data-duration>00:00</p>
          </div>
        </div>
      </header>

      <div class="px-4">
        <div class="stepper" data-stepper></div>
      </div>

      <div class="px-4 pb-4 space-y-4" data-body></div>

      <div class="px-4 pb-3 flex gap-2">
        <button class="btn btn-secondary flex-1" type="button" data-prev>‹ Anterior</button>
        <button class="btn btn-secondary flex-1" type="button" data-next>Próximo ›</button>
      </div>
      <div class="px-4 pb-6 space-y-2">
        <button class="btn btn-primary w-full" type="button" data-finish>Finalizar treino</button>
        <button class="btn btn-discard w-full" type="button" data-discard-session>Descartar treino</button>
      </div>
    `;

    const discard = async (e) => {
      e.preventDefault();
      if (!active) { location.hash = '#/treinar'; return; }
      const hasSets = active.entries.some(en => en.sets.length > 0);
      const ok = await confirmDialog(
        hasSets
          ? 'Descartar este treino? As séries registradas não serão salvas no histórico.'
          : 'Descartar este treino?',
        { confirmText: 'Descartar', danger: true }
      );
      if (!ok) return;
      await clearActive();
      toast('Treino descartado');
      location.hash = '#/treinar';
    };
    section.querySelector('[data-leave]').addEventListener('click', discard);
    section.querySelector('[data-discard-session]').addEventListener('click', discard);

    section.querySelector('[data-prev]').addEventListener('click', () => {
      if (!active || active.currentIndex <= 0) return;
      active.currentIndex--;
      persistActive();
      renderSession();
    });
    section.querySelector('[data-next]').addEventListener('click', () => {
      if (!active) return;
      if (active.currentIndex < active.entries.length - 1) {
        active.currentIndex++;
        persistActive();
        renderSession();
      } else {
        addExercise();
      }
    });
    section.querySelector('[data-finish]').addEventListener('click', finishSession);

    section.querySelector('[data-stepper]').addEventListener('click', (e) => {
      const chip = e.target.closest('[data-jump]');
      if (!chip || !active) return;
      active.currentIndex = Number(chip.dataset.jump);
      persistActive();
      renderSession();
    });

    const body = section.querySelector('[data-body]');

    body.addEventListener('click', async (e) => {
      if (!active) return;
      const ent = currentEntry();
      if (!ent) return;

      if (e.target.closest('[data-add-set]')) { addSet(ent); return; }
      if (e.target.closest('[data-add-exercise]')) { addExercise(); return; }

      if (e.target.closest('[data-del-set]')) {
        const row = e.target.closest('[data-set-idx]');
        if (!row) return;
        ent.sets.splice(Number(row.dataset.setIdx), 1);
        persistActive();
        renderSession();
        return;
      }
      if (e.target.closest('[data-timer-toggle]')) { toggleTimer(ent.exerciseId); return; }
      if (e.target.closest('[data-timer-reset]')) { resetTimer(ent.exerciseId); return; }

      if (e.target.closest('[data-remove-exercise]')) {
        const ok = await confirmDialog(
          `Remover "${ent._nome}" desta sessão?`,
          { confirmText: 'Remover', danger: true }
        );
        if (!ok) return;
        active.entries.splice(active.currentIndex, 1);
        if (active.currentIndex >= active.entries.length) {
          active.currentIndex = Math.max(0, active.entries.length - 1);
        }
        persistActive();
        renderSession();
      }
    });

    body.addEventListener('input', (e) => {
      const ent = currentEntry();
      if (!ent) return;

      const setRow = e.target.closest('[data-set-idx]');
      if (setRow && e.target.matches('[data-val]')) {
        const set = ent.sets[Number(setRow.dataset.setIdx)];
        if (!set) return;
        const v = e.target.value.trim();
        const num = v === '' ? null : Math.max(0, Math.floor(Number(v)));
        if (ent._tipo === 'tempo') set.tempoSeg = num;
        else set.reps = num;
        persistActive();
        const hint = body.querySelector('[data-level-hint]');
        if (hint) hint.outerHTML = levelHintHtml(ent);
        return;
      }
      if (e.target.matches('[data-notes]')) {
        ent.notes = e.target.value;
        persistActive();
      }
    });

    // Série concluída (valor confirmado) → inicia o descanso automaticamente
    body.addEventListener('change', (e) => {
      const ent = currentEntry();
      const setRow = e.target.closest('[data-set-idx]');
      if (!ent || !setRow || !e.target.matches('[data-val]')) return;
      const set = ent.sets[Number(setRow.dataset.setIdx)];
      const val = ent._tipo === 'tempo' ? set?.tempoSeg : set?.reps;
      if (!set || !(val > 0) || set._done) return;
      set._done = true;
      setRow.classList.add('is-done');
      const num = setRow.querySelector('.set-row__num');
      if (num) num.textContent = '✓';
      persistActive();
      startRest();
    });

    // Enter no teclado confirma a série
    body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('[data-val]')) {
        e.preventDefault();
        e.target.blur();
      }
    });

    // Destrava o áudio do alerta (iOS exige gesto do usuário)
    section.addEventListener('pointerdown', unlockAudio, { passive: true });
    section.addEventListener('keydown', unlockAudio);

    section.dataset.ready = '1';
  }

  startDurationTicker();
  if (active.rest) restoreRest(active.rest);
  renderSession();
}

/* ------------------------------------------------------------------ */
/*  Helpers de sessão                                                  */
/* ------------------------------------------------------------------ */

function currentEntry() {
  if (!active) return null;
  return active.entries[active.currentIndex] || null;
}

function addSet(ent) {
  const newSet = ent._tipo === 'tempo' ? { tempoSeg: null } : { reps: null };
  ent.sets.push(newSet);
  persistActive();
  renderSession();
  requestAnimationFrame(() => {
    const inputs = root.querySelectorAll('[data-val]');
    inputs[inputs.length - 1]?.focus();
  });
}

async function addExercise() {
  if (!active) return;
  const current = active.entries.map(e => e.exerciseId);
  const ex = await openExercisePicker({ excludeIds: current, title: 'Adicionar exercício' });
  if (!ex) return;
  active.entries.push({
    exerciseId: ex.id,
    notes: '',
    sets: [],
    _nome: ex.nome,
    _grupo: ex.grupo,
    _tipo: ex.tipo,
  });
  active.currentIndex = active.entries.length - 1;
  persistActive();
  renderSession();
  toast(`"${ex.nome}" adicionado`, { type: 'success' });
}

/* ------------------------------------------------------------------ */
/*  Cronômetro                                                         */
/* ------------------------------------------------------------------ */

function timerState(exerciseId) {
  if (!timers.has(exerciseId)) {
    timers.set(exerciseId, { running: false, elapsedMs: 0, startedAt: null, timeoutId: null });
  }
  return timers.get(exerciseId);
}
function timerElapsedMs(exerciseId) {
  const t = timerState(exerciseId);
  if (!t.running) return t.elapsedMs;
  return t.elapsedMs + (Date.now() - t.startedAt);
}
function formatTimer(ms) {
  const total = Math.floor(ms / 1000);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}
function toggleTimer(exerciseId) {
  const t = timerState(exerciseId);
  if (t.running) {
    t.elapsedMs += Date.now() - t.startedAt;
    t.running = false; t.startedAt = null;
    if (t.timeoutId) clearTimeout(t.timeoutId);
    t.timeoutId = null;
  } else {
    t.running = true; t.startedAt = Date.now();
    tickTimer(exerciseId);
  }
  renderTimer(exerciseId);
}
function resetTimer(exerciseId) {
  const t = timerState(exerciseId);
  t.running = false; t.elapsedMs = 0; t.startedAt = null;
  if (t.timeoutId) clearTimeout(t.timeoutId);
  t.timeoutId = null;
  renderTimer(exerciseId);
}
function tickTimer(exerciseId) {
  const t = timers.get(exerciseId);
  if (!t || !t.running) return;
  renderTimer(exerciseId);
  t.timeoutId = setTimeout(() => tickTimer(exerciseId), 200);
}
function renderTimer(exerciseId) {
  if (!root) return;
  const ent = currentEntry();
  if (!ent || ent.exerciseId !== exerciseId) return;
  const display = root.querySelector('[data-timer-display]');
  const btn = root.querySelector('[data-timer-toggle]');
  const t = timers.get(exerciseId);
  if (display) display.textContent = formatTimer(timerElapsedMs(exerciseId));
  if (btn) btn.textContent = t?.running ? 'Pausar' : 'Iniciar';
}

function startDurationTicker() {
  stopDurationTicker();
  const upd = () => {
    if (!root || !active) return;
    const el = root.querySelector('[data-duration]');
    if (!el) return;
    el.textContent = formatTimer(Date.now() - new Date(active.startedAt).getTime());
  };
  upd();
  durationInterval = setInterval(upd, 1000);
}
function stopDurationTicker() {
  if (durationInterval) { clearInterval(durationInterval); durationInterval = null; }
}

/* ------------------------------------------------------------------ */
/*  Render                                                             */
/* ------------------------------------------------------------------ */

function renderSession() {
  if (!root || !active) return;

  root.querySelector('[data-workout-label]').textContent = active.workoutId ? 'Treino' : 'Avulso';
  root.querySelector('[data-workout-name]').textContent  = active.workoutNome || 'Sessão';

  renderStepper();
  renderBody();
  renderNav();
}

function renderStepper() {
  const el = root.querySelector('[data-stepper]');
  if (!el) return;
  if (!active.entries.length) { el.innerHTML = ''; return; }
  el.innerHTML = active.entries.map((ent, i) => {
    const cls = [
      'step',
      i === active.currentIndex ? 'is-active' : '',
      ent.sets.length > 0 ? 'is-done' : '',
    ].filter(Boolean).join(' ');
    return `
      <button class="${cls}" type="button" data-jump="${i}">
        <span class="step__idx">${i + 1}</span>
        <span class="step__label">${escapeHtml(ent._nome)}</span>
      </button>
    `;
  }).join('');
  el.querySelector('.step.is-active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}

function levelHintHtml(ent) {
  if (!ent._familia || !ent._metaReps) return '';
  const isTempo = ent._tipo === 'tempo';
  const unit = isTempo ? 's' : 'reps';
  const noMax = ent.sets.filter(x => (isTempo ? x.tempoSeg : x.reps) >= ent._metaReps).length;
  const pronto = noMax >= SERIES_ALVO;
  return `
    <div class="level-hint ${pronto ? 'is-ready' : ''}" data-level-hint>
      <div class="level-hint__dots">
        ${Array.from({ length: SERIES_ALVO }, (_, i) => `<span class="${i < noMax ? 'is-on' : ''}"></span>`).join('')}
      </div>
      <p>${pronto
        ? 'Pronto para subir de nível! Finalize o treino para liberar o próximo exercício.'
        : `Faça ${SERIES_ALVO} séries de <b>${ent._metaReps} ${unit}</b> para subir de nível.`}</p>
    </div>`;
}

function renderBody() {
  const body = root.querySelector('[data-body]');
  if (!body) return;

  if (!active.entries.length) {
    body.innerHTML = `
      <div class="card text-center py-8">
        <p class="text-muted text-sm mb-3">Nenhum exercício na sessão ainda.</p>
        <button class="btn btn-primary" type="button" data-add-exercise>+ Adicionar exercício</button>
      </div>
    `;
    return;
  }

  const ent = currentEntry();
  if (!ent) return;
  const isTempo = ent._tipo === 'tempo';
  const unit = isTempo ? 's' : 'reps';
  const metaReps = ent._metaMin != null && ent._metaReps != null
    ? `${ent._metaMin}–${ent._metaReps}`
    : (ent._metaReps ?? '—');
  const meta = (ent._metaSeries != null || ent._metaReps != null)
    ? `<p class="text-xs text-muted mt-1">Meta: ${ent._metaSeries ?? '—'} × ${metaReps} ${unit}</p>`
    : '';
  const levelHint = levelHintHtml(ent);
  const info = infoEscada({ nome: ent._nome });
  const t = timerState(ent.exerciseId);

  body.innerHTML = `
    <div class="card">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0">
          <p class="text-[11px] uppercase tracking-[0.14em] text-muted">
            ${escapeHtml(ent._grupo || '')}${isTempo ? ' · Tempo' : ''}
          </p>
          <h2 class="text-lg font-semibold tracking-tight truncate">${escapeHtml(ent._nome)}</h2>
          ${info ? `<p class="mt-1">${levelBadge(info)}</p>` : ''}
          ${meta}
        </div>
        <button class="icon-btn icon-btn--danger" type="button" data-remove-exercise aria-label="Remover exercício">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
        </button>
      </div>

      ${levelHint}

      ${isTempo ? `
      <div class="timer-row mt-3">
        <span class="timer-display tabular-nums" data-timer-display>${formatTimer(timerElapsedMs(ent.exerciseId))}</span>
        <button class="btn btn-secondary text-sm" type="button" data-timer-toggle>${t.running ? 'Pausar' : 'Iniciar'}</button>
        <button class="btn btn-ghost text-sm" type="button" data-timer-reset>Zerar</button>
      </div>` : ''}
    </div>

    <div class="card">
      <div class="flex items-center justify-between mb-3">
        <h3 class="text-sm font-semibold">Séries</h3>
        <span class="text-xs text-muted">
          ${ent.sets.length} ${ent.sets.length === 1 ? 'série' : 'séries'}
        </span>
      </div>

      <ol class="set-list">
        ${ent.sets.map((s, i) => renderSetRow(s, i, ent._tipo)).join('')}
      </ol>

      ${ent.sets.length === 0
        ? `<p class="text-xs text-muted text-center py-2">Nenhuma série ainda. Toque em "+ Série".</p>`
        : ''}

      <button class="btn btn-primary w-full mt-3" type="button" data-add-set>+ Série</button>
    </div>

    <div class="card">
      <label class="block">
        <span class="label">Notas do exercício (opcional)</span>
        <textarea class="input" rows="2" data-notes
          placeholder="Sensação, ajustes de execução…">${escapeHtml(ent.notes || '')}</textarea>
      </label>
    </div>

    <div class="flex justify-center pt-1">
      <button class="btn btn-ghost text-sm" type="button" data-add-exercise>+ Adicionar exercício à sessão</button>
    </div>
  `;
}

function renderSetRow(set, idx, tipo) {
  const isTempo = tipo === 'tempo';
  const val = isTempo ? set.tempoSeg : set.reps;
  const unit = isTempo ? 's' : 'reps';
  return `
    <li class="set-row ${set._done ? 'is-done' : ''}" data-set-idx="${idx}">
      <span class="set-row__num">${set._done ? '✓' : idx + 1}</span>
      <input class="input input--sm set-row__input" type="number" inputmode="numeric"
             min="0" step="1" data-val value="${val == null ? '' : val}" placeholder="—" />
      <span class="set-row__unit">${unit}</span>
      <button class="icon-btn icon-btn--danger" type="button" data-del-set aria-label="Remover série">
        <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>
    </li>
  `;
}

function renderNav() {
  const prev = root.querySelector('[data-prev]');
  const next = root.querySelector('[data-next]');
  if (!active || !active.entries.length) {
    if (prev) prev.disabled = true;
    if (next) next.disabled = true;
    return;
  }
  if (prev) prev.disabled = active.currentIndex === 0;
  if (next) {
    const isLast = active.currentIndex >= active.entries.length - 1;
    next.textContent = isLast ? '+ Adicionar' : 'Próximo ›';
  }
}

/* ------------------------------------------------------------------ */
/*  Finalização + resumo                                               */
/* ------------------------------------------------------------------ */

async function finishSession() {
  if (!active) return;

  const totalSets = active.entries.reduce((sum, e) => sum + e.sets.length, 0);
  if (totalSets === 0) {
    const ok = await confirmDialog(
      'Nenhuma série registrada. Finalizar mesmo assim?',
      { confirmText: 'Finalizar' }
    );
    if (!ok) return;
  }

  const ok = await confirmDialog(
    'Finalizar o treino? A sessão será salva no histórico.',
    { confirmText: 'Finalizar' }
  );
  if (!ok) return;

  const duracaoMs = Date.now() - new Date(active.startedAt).getTime();

  const entries = active.entries.map(ent => {
    const cleanSets = ent.sets
      .map(s => ent._tipo === 'tempo'
        ? { tempoSeg: s.tempoSeg ?? 0 }
        : { reps: s.reps ?? 0 })
      .filter(s => ('reps' in s) ? s.reps > 0 : s.tempoSeg > 0);
    return {
      exerciseId: ent.exerciseId,
      sets: cleanSets,
      notas: ent.notes || '',
    };
  }).filter(e => e.sets.length > 0);

  if (!entries.length) {
    toast('Nenhuma série válida para salvar', { type: 'error' });
    return;
  }

  const session = {
    id: active.id,
    workoutId: active.workoutId || null,
    workoutNome: active.workoutNome || null,
    data: active.startedAt,
    duracaoMs,
    entries,
  };

  try {
    await db.put('sessions', session);
    await store.refresh('sessions');
    await clearActive();
    let resultado = null;
    try { resultado = await avaliarSessao(session); }
    catch (err) { console.error('[session] progressão', err); }
    showSummary(session, resultado);
    location.hash = '#/historico';
  } catch (err) {
    console.error('[session] save', err);
    toast('Não foi possível salvar a sessão', { type: 'error' });
  }
}

function renderMudancas(mudancas) {
  const subidas = mudancas.filter(m => m.para);
  const noTopo = mudancas.filter(m => !m.para && m.limite === 'max');
  if (!subidas.length && !noTopo.length) return '';
  return `
    <div class="level-up mt-4 text-left">
      ${subidas.map(m => `
        <div class="level-up__row">
          <span class="level-up__icon">${m.subiu ? '↑' : '↓'}</span>
          <div class="min-w-0">
            <p class="text-[11px] uppercase tracking-[0.14em] ${m.subiu ? 'text-accent' : 'text-muted'}">
              ${escapeHtml(m.titulo)} · ${m.subiu ? 'subiu de nível' : 'nível reduzido'}
            </p>
            <p class="text-sm"><span class="text-muted line-through">${escapeHtml(m.de.nome)}</span></p>
            <p class="text-sm font-semibold">${escapeHtml(m.para.nome)}</p>
          </div>
        </div>
      `).join('')}
      ${noTopo.map(m => `
        <p class="text-xs text-muted">${escapeHtml(m.titulo)}: você já está no último exercício da progressão. 🏆</p>
      `).join('')}
    </div>
  `;
}

function showSummary(session, resultado = null) {
  const exMap = new Map(store.get().exercises.map(e => [e.id, e]));
  let totalSets = 0, totalReps = 0, totalSeg = 0;
  for (const ent of session.entries) {
    totalSets += ent.sets.length;
    for (const s of ent.sets) {
      if ('tempoSeg' in s) totalSeg += s.tempoSeg || 0;
      else totalReps += s.reps || 0;
    }
  }
  const parts = [
    `${session.entries.length} exercício${session.entries.length === 1 ? '' : 's'}`,
    `${totalSets} série${totalSets === 1 ? '' : 's'}`,
  ];
  if (totalReps > 0) parts.push(`${totalReps} reps`);
  if (totalSeg > 0) parts.push(`${totalSeg}s em tempo`);

  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <div class="sheet__scroll px-4 pt-3 pb-4 text-center">
      <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Sessão concluída</p>
      <h2 class="text-2xl font-semibold tracking-tight mt-1">${escapeHtml(session.workoutNome || 'Treino')}</h2>
      <p class="text-sm text-muted mt-1">${parts.join(' · ')}</p>
      <p class="text-3xl font-semibold tabular-nums mt-4">${formatTimer(session.duracaoMs)}</p>
      <p class="text-[11px] uppercase tracking-[0.14em] text-muted mt-1">duração</p>
      <div data-mudancas>${renderMudancas(resultado?.mudancas || [])}</div>
      ${resultado?.familias?.length ? `
        <div class="mt-5" data-feedback>
          <p class="text-sm font-medium">Como foi o treino?</p>
          <div class="grid grid-cols-3 gap-2 mt-2">
            <button class="btn btn-secondary text-sm px-2" type="button" data-fb="-1">Muito difícil</button>
            <button class="btn btn-secondary text-sm px-2" type="button" data-fb="0">Na medida</button>
            <button class="btn btn-secondary text-sm px-2" type="button" data-fb="1">Muito fácil</button>
          </div>
        </div>` : ''}
      <button class="btn btn-primary w-full mt-5" type="button" data-close>Concluir</button>
    </div>
  `);

  const fb = ctx.el.querySelector('[data-feedback]');
  fb?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-fb]');
    if (!btn) return;
    const delta = Number(btn.dataset.fb);
    fb.querySelectorAll('button').forEach(b => { b.disabled = true; });
    if (delta === 0) {
      fb.innerHTML = '<p class="text-sm text-muted">Ótimo! Continue assim.</p>';
      return;
    }
    try {
      const mudancas = await ajustarFamilias(resultado.familias, delta, delta > 0 ? 'facil' : 'dificil');
      const mudou = mudancas.filter(m => m.para);
      fb.innerHTML = mudou.length
        ? `<p class="text-sm text-muted">${delta > 0
            ? 'Anotado! Os exercícios ficaram mais desafiadores:'
            : 'Anotado! Os exercícios ficaram mais acessíveis:'}</p>`
        : `<p class="text-sm text-muted">${delta > 0
            ? 'Você já está no nível máximo desses exercícios.'
            : 'Você já está no nível mais básico desses exercícios.'}</p>`;
      if (mudou.length) fb.insertAdjacentHTML('beforeend', renderMudancas(mudou));
    } catch (err) {
      console.error('[session] feedback', err);
      toast(err.userMessage || 'Não foi possível ajustar o nível.', { type: 'error' });
      fb.querySelectorAll('button').forEach(b => { b.disabled = false; });
    }
  });
}