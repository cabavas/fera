// workouts.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, confirmDialog, openSheet } from './ui.js';
import { openExercisePicker } from './exercise-picker.js';
import { startSessionFromWorkout, startEmptySession } from './sessions.js';

let treinarRoot = null;
let builderRoot = null;
let builderState = null; // { workout }
let builderId = null;
let persistTimer = null;

/* ---------------- Tela Treinar (lista de treinos) ---------------- */

export function mountTreinar(section) {
  treinarRoot = section;

  section.querySelector('[data-action="new-workout"]')
    ?.addEventListener('click', openNewWorkout);

  section.querySelector('[data-action="start-empty"]')
    ?.addEventListener('click', startEmptySession);

  const list = section.querySelector('#workout-list');
  list?.addEventListener('click', async (e) => {
    const li = e.target.closest('[data-id]');
    if (!li) return;
    const id = li.dataset.id;

    if (e.target.closest('[data-start]')) {
      await startSessionFromWorkout(id);
    } else if (e.target.closest('[data-edit]')) {
      location.hash = `#/treino/${id}`;
    } else if (e.target.closest('[data-del]')) {
      const w = store.get().workouts.find(x => x.id === id);
      if (!w) return;
      const ok = await confirmDialog(`Excluir o treino "${w.nome}"?`, { confirmText: 'Excluir', danger: true });
      if (!ok) return;
      await db.del('workouts', id);
      await store.refresh('workouts');
      toast('Treino excluído', { type: 'success' });
    }
  });

  store.subscribe(() => renderTreinarList());
  store.refresh('workouts');
  renderTreinarList();
}

function renderTreinarList() {
  if (!treinarRoot) return;
  const list = treinarRoot.querySelector('#workout-list');
  const empty = treinarRoot.querySelector('#workout-empty');
  if (!list) return;

  const items = store.get().workouts || [];
  empty.hidden = items.length > 0;

  list.innerHTML = items.map(w => {
    const count = (w.itens?.length ?? w.exerciseIds?.length ?? 0);
    return `
      <li class="card list-row" data-id="${w.id}">
        <button class="flex-1 min-w-0 text-left" type="button" data-start>
          <p class="font-medium truncate">${escapeHtml(w.nome)}</p>
          <p class="text-xs text-muted mt-0.5">
            ${count} exercício${count === 1 ? '' : 's'}
          </p>
        </button>
        <button class="icon-btn" type="button" data-edit aria-label="Editar treino">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 20h4L20 8l-4-4L4 16v4z"/>
          </svg>
        </button>
        <button class="icon-btn icon-btn--danger" type="button" data-del aria-label="Excluir treino">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12"/>
          </svg>
        </button>
      </li>
    `;
  }).join('');
}

async function openNewWorkout() {
  const nome = await promptName({
    title: 'Novo treino',
    placeholder: 'Ex.: Treino A — Peito e tríceps',
    confirmText: 'Criar',
  });
  if (!nome) return;

  const w = {
    id: newId(),
    nome,
    itens: [],
    exerciseIds: [],
    criadoEm: new Date().toISOString(),
  };
  await db.put('workouts', w);
  await store.refresh('workouts');
  toast('Treino criado', { type: 'success' });
  location.hash = `#/treino/${w.id}`;
}

/* ---------------- Builder de treino ---------------- */

export function mountBuilder(section, { param } = {}) {
  builderRoot = section;

  if (!param) {
    location.hash = '#/treinar';
    return;
  }

  if (!section.dataset.ready) {
    section.innerHTML = `
      <header class="screen-header">
        <a href="#/treinar" class="text-xs text-muted">← Treinos</a>
        <div class="flex items-start justify-between gap-3 mt-1">
          <button class="text-left min-w-0 flex-1" type="button" data-rename>
            <h1 class="text-2xl font-semibold tracking-tight truncate" data-name>—</h1>
            <p class="text-xs text-muted mt-0.5">Toque no nome para renomear</p>
          </button>
        </div>
      </header>
      <div class="px-4 space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-[11px] uppercase tracking-[0.18em] text-muted">Exercícios</h2>
          <button class="btn btn-ghost text-sm" type="button" data-add>+ Adicionar</button>
        </div>
        <ol data-itens class="space-y-2"></ol>
        <p data-empty class="empty-state" hidden>
          Nenhum exercício ainda.<br/>Toque em <b>+ Adicionar</b> para montar o treino.
        </p>
      </div>
    `;

    section.querySelector('[data-rename]').addEventListener('click', async () => {
      if (!builderState) return;
      const nome = await promptName({
        title: 'Renomear treino',
        initial: builderState.workout.nome,
        confirmText: 'Salvar',
      });
      if (!nome) return;
      builderState.workout.nome = nome;
      await persistBuilder(true);
      renderBuilder();
    });

    section.querySelector('[data-add]').addEventListener('click', async () => {
      if (!builderState) return;
      const current = builderState.workout.itens.map(i => i.exerciseId);
      const ex = await openExercisePicker({ excludeIds: current, title: 'Adicionar exercício' });
      if (!ex) return;
      builderState.workout.itens.push({ exerciseId: ex.id, metaSeries: null, metaReps: null });
      await persistBuilder(true);
      renderBuilder();
      toast(`"${ex.nome}" adicionado`, { type: 'success' });
    });

    const ol = section.querySelector('[data-itens]');

    ol.addEventListener('click', async (e) => {
      const li = e.target.closest('[data-idx]');
      if (!li || !builderState) return;
      const idx = Number(li.dataset.idx);
      const arr = builderState.workout.itens;

      if (e.target.closest('[data-up]')) {
        if (idx === 0) return;
        [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
        await persistBuilder(true); renderBuilder();
      } else if (e.target.closest('[data-down]')) {
        if (idx >= arr.length - 1) return;
        [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
        await persistBuilder(true); renderBuilder();
      } else if (e.target.closest('[data-remove]')) {
        const [removed] = arr.splice(idx, 1);
        await persistBuilder(true);
        renderBuilder();
        if (removed) toast('Exercício removido do treino');
      }
    });

    ol.addEventListener('input', (e) => {
      const li = e.target.closest('[data-idx]');
      if (!li || !builderState) return;
      const item = builderState.workout.itens[Number(li.dataset.idx)];
      if (!item) return;
      if (e.target.matches('[data-series]')) {
        item.metaSeries = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
        schedulePersist();
      } else if (e.target.matches('[data-reps]')) {
        item.metaReps = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
        schedulePersist();
      }
    });

    section.dataset.ready = '1';
  }

  loadBuilder(param);
}

async function loadBuilder(id) {
  const w = await db.getById('workouts', id);
  if (!w) {
    toast('Treino não encontrado', { type: 'error' });
    location.hash = '#/treinar';
    return;
  }
  if (!Array.isArray(w.itens)) {
    w.itens = (w.exerciseIds || []).map(exId => ({
      exerciseId: exId, metaSeries: null, metaReps: null,
    }));
  }
  builderId = id;
  builderState = { workout: w };

  if (!store.get().exercises.length) await store.refresh('exercises');
  renderBuilder();
}

function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => persistBuilder(true), 350);
}

async function persistBuilder(silent = false) {
  if (!builderState) return;
  const w = builderState.workout;
  w.exerciseIds = w.itens.map(i => i.exerciseId);
  await db.put('workouts', w);
  await store.refresh('workouts');
  if (!silent) toast('Treino salvo', { type: 'success' });
}

function renderBuilder() {
  if (!builderRoot || !builderState) return;
  const w = builderState.workout;

  builderRoot.querySelector('[data-name]').textContent = w.nome;

  const ol = builderRoot.querySelector('[data-itens]');
  const empty = builderRoot.querySelector('[data-empty]');
  const exMap = new Map((store.get().exercises || []).map(e => [e.id, e]));

  const itens = w.itens;
  empty.hidden = itens.length > 0;

  ol.innerHTML = itens.map((it, i) => {
    const ex = exMap.get(it.exerciseId);
    const nome = ex ? ex.nome : '(exercício removido)';
    const grupo = ex ? ex.grupo : '—';
    const isTempo = ex?.tipo === 'tempo';
    return `
      <li class="card builder-item" data-idx="${i}">
        <div class="flex items-center gap-1.5">
          <div class="min-w-0 flex-1">
            <p class="font-medium truncate">${escapeHtml(nome)}</p>
            <p class="text-xs text-muted mt-0.5">
              ${escapeHtml(grupo)}${isTempo ? ' · Tempo' : ''}
            </p>
          </div>
          <button class="icon-btn" type="button" data-up aria-label="Subir" ${i === 0 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round"><path d="M6 15l6-6 6 6"/></svg>
          </button>
          <button class="icon-btn" type="button" data-down aria-label="Descer" ${i === itens.length - 1 ? 'disabled' : ''}>
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
          </button>
          <button class="icon-btn icon-btn--danger" type="button" data-remove aria-label="Remover">
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
                 stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2 mt-3">
          <label class="block">
            <span class="text-[11px] text-muted">Séries (meta)</span>
            <input type="number" min="0" inputmode="numeric" class="input input--sm"
                   data-series placeholder="—" value="${it.metaSeries ?? ''}" />
          </label>
          <label class="block">
            <span class="text-[11px] text-muted">${isTempo ? 'Segundos (meta)' : 'Reps (meta)'}</span>
            <input type="number" min="0" inputmode="numeric" class="input input--sm"
                   data-reps placeholder="—" value="${it.metaReps ?? ''}" />
          </label>
        </div>
      </li>
    `;
  }).join('');
}

/* ---------------- Helper: sheet de nome ---------------- */

function promptName({ title, placeholder = '', initial = '', confirmText = 'Salvar' }) {
  return new Promise((resolve) => {
    let resolved = false;
    const done = (v) => { if (resolved) return; resolved = true; resolve(v); };

    const ctx = openSheet(`
      <div class="sheet__handle"></div>
      <header class="px-4 pb-2 flex items-center justify-between">
        <h2 class="text-lg font-semibold">${escapeHtml(title)}</h2>
        <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
      </header>
      <form class="px-4 pb-4 space-y-3" data-form>
        <input class="input" name="nome" autocomplete="off"
               placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(initial)}" />
        <div class="flex gap-2 pt-1">
          <button type="button" class="btn btn-secondary flex-1" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary flex-1">${escapeHtml(confirmText)}</button>
        </div>
      </form>
    `, { onClose: () => done(null) });

    const input = ctx.el.querySelector('[name="nome"]');
    setTimeout(() => input.focus(), 90);

    ctx.el.querySelector('[data-form]').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const v = input.value.trim();
      if (!v) { toast('Informe um nome', { type: 'error' }); input.focus(); return; }
      done(v);
      ctx.close();
    });
  });
}