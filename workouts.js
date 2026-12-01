// workouts.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, confirmDialog, openSheet, levelBadge } from './ui.js';
import { openExercisePicker } from './exercise-picker.js';
import { startSessionFromWorkout, startEmptySession } from './sessions.js';
import { ESCADA_POR_KEY, infoEscada } from './seed.js';
import { ajustarFamilias, familiasAtivas, passoAtual, passoMaximo, metaTexto, garantirTreino } from './program.js';
import { nivelSlug } from './nivel.js';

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

  section.querySelector('#program-card')?.addEventListener('click', async (e) => {
    const p = store.get().settings.program;
    if (e.target.closest('[data-program-start]') && p?.workoutId) {
      await startSessionFromWorkout(p.workoutId);
    } else if (e.target.closest('[data-program-adjust]')) {
      openAjusteNiveis();
    }
  });

  store.subscribe(() => { renderTreinarList(); renderProgramCard(); });
  Promise.all([store.refresh('workouts'), store.refresh('settings'), store.refresh('exercises')])
    .then(async () => {
      const p = store.get().settings.program;
      if (p && !store.get().workouts.some(w => w.id === p.workoutId)) await garantirTreino();
    });
  renderTreinarList();
  renderProgramCard();
}

/* ---------------- Card do treino automático ---------------- */

function renderProgramCard() {
  const el = treinarRoot?.querySelector('#program-card');
  if (!el) return;
  const p = store.get().settings.program;

  if (!p) {
    el.innerHTML = `
      <div class="card program-card">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Comece por aqui</p>
        <h2 class="text-lg font-semibold mt-1">Descubra seu nível</h2>
        <p class="text-sm text-muted mt-1">4 perguntas rápidas e o app monta um treino sob medida para você.</p>
        <a href="#/nivel" class="btn btn-primary w-full mt-3">Fazer teste de nível</a>
      </div>
    `;
    return;
  }

  const w = store.get().workouts.find(x => x.id === p.workoutId);
  const itens = familiasAtivas(p).map(escada => ({ escada, passo: passoAtual(p, escada.key) }));
  el.innerHTML = `
    <div class="card program-card">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Escolhido pelo seu nível</p>
          <h2 class="text-lg font-semibold mt-0.5">${escapeHtml(w?.nome || 'Meu treino')}</h2>
        </div>
        <button class="btn btn-ghost text-sm shrink-0" type="button" data-program-adjust>Ajustar</button>
      </div>
      <ul class="mt-2 divide-y divide-line">
        ${itens.map(({ escada, passo }) => `
          <li class="py-2.5 flex items-center gap-3">
            <div class="min-w-0 flex-1">
              <p class="text-[10.5px] uppercase tracking-[0.14em] text-muted">${escapeHtml(escada.titulo)}</p>
              <p class="text-sm font-medium truncate">${escapeHtml(passo.nome)}</p>
            </div>
            <div class="text-right shrink-0">
              <span class="level-chip level-chip--${nivelSlug(passo.nivel)}">${escapeHtml(passo.nivel)}</span>
              <p class="text-[11px] text-muted mt-1 tabular-nums">${metaTexto(passo)}</p>
            </div>
          </li>
        `).join('')}
      </ul>
      <button class="btn btn-primary w-full mt-2 py-3" type="button" data-program-start ${w ? '' : 'disabled'}>
        Iniciar treino
      </button>
      <p class="text-[11px] text-muted text-center mt-2">
        Faça 3 séries no máximo da meta e o app sobe você de nível.
      </p>
    </div>
  `;
}

function openAjusteNiveis() {
  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <header class="px-4 pt-2 pb-1 flex items-center justify-between">
      <h2 class="text-lg font-semibold">Ajustar níveis</h2>
      <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
    </header>
    <p class="px-4 text-sm text-muted">Use <b>−</b> se está difícil demais e <b>+</b> se está fácil demais.</p>
    <div class="sheet__scroll px-4 py-3 space-y-2" data-rows></div>
    <div class="px-4 pb-4">
      <a href="#/nivel" class="btn btn-secondary w-full" data-close-nav>Refazer teste de nível</a>
    </div>
  `);

  const rowsEl = ctx.el.querySelector('[data-rows]');
  const render = () => {
    const p = store.get().settings.program;
    if (!p) { ctx.close(); return; }
    rowsEl.innerHTML = familiasAtivas(p).map(escada => {
      const idx = Math.min(p.passos[escada.key] ?? 0, passoMaximo(escada, p.temBarra));
      const passo = passoAtual(p, escada.key);
      const max = passoMaximo(escada, p.temBarra);
      return `
        <div class="card flex items-center gap-2" data-key="${escada.key}">
          <button class="icon-btn" type="button" data-delta="-1" aria-label="Mais fácil" ${idx <= 0 ? 'disabled' : ''}>−</button>
          <div class="min-w-0 flex-1 text-center">
            <p class="text-[10.5px] uppercase tracking-[0.14em] text-muted">
              ${escapeHtml(escada.titulo)} · ${idx + 1}/${max + 1}
            </p>
            <p class="text-sm font-medium truncate">${escapeHtml(passo.nome)}</p>
            <span class="level-chip level-chip--${nivelSlug(passo.nivel)} mt-1">${escapeHtml(passo.nivel)}</span>
          </div>
          <button class="icon-btn" type="button" data-delta="1" aria-label="Mais difícil" ${idx >= max ? 'disabled' : ''}>+</button>
        </div>
      `;
    }).join('');
  };
  render();

  rowsEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delta]');
    if (!btn) return;
    const key = btn.closest('[data-key]').dataset.key;
    btn.disabled = true;
    const [m] = await ajustarFamilias([key], Number(btn.dataset.delta), 'manual');
    if (m?.para) toast(`${ESCADA_POR_KEY[key].titulo}: ${m.para.nome}`, { type: 'success' });
    render();
  });
  ctx.el.querySelector('[data-close-nav]').addEventListener('click', () => ctx.close());
}

function renderTreinarList() {
  if (!treinarRoot) return;
  const list = treinarRoot.querySelector('#workout-list');
  const empty = treinarRoot.querySelector('#workout-empty');
  if (!list) return;

  const programId = store.get().settings.program?.workoutId;
  const items = (store.get().workouts || []).filter(w => w.id !== programId);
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
        delete item.metaRepsMin;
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
            <p class="text-xs text-muted mt-0.5 flex items-center gap-1.5 flex-wrap">
              ${infoEscada(ex)
                ? `<span>${escapeHtml(infoEscada(ex).escada.titulo)}</span>${levelBadge(infoEscada(ex))}`
                : `<span>${escapeHtml(grupo)}</span>`}
              ${isTempo ? '<span>· Tempo</span>' : ''}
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