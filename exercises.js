// exercises.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, confirmDialog, openSheet, levelBadge, nivelSlug } from './ui.js';
import { infoEscada, compararPorEscada } from './seed.js';

export const GRUPOS = ['Peito', 'Costas', 'Pernas', 'Ombros', 'Braços', 'Core', 'Full Body'];

let root = null;
let search = '';
let filtroGrupo = '';

export function mountExercises(section) {
  root = section;
  root.innerHTML = `
    <header class="screen-header">
      <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Biblioteca</p>
      <div class="flex items-center justify-between gap-3">
        <h1 class="text-2xl font-semibold tracking-tight">Exercícios</h1>
        <button class="btn btn-primary text-sm" type="button" data-new>+ Novo</button>
      </div>
    </header>
    <div class="px-4 space-y-3">
      <input class="input" type="search" placeholder="Buscar por nome ou grupo…" data-search />
      <div class="chip-row" data-filters></div>
      <ul data-list class="space-y-5"></ul>
      <p data-empty class="empty-state" hidden></p>
    </div>
  `;

  const searchEl = root.querySelector('[data-search]');
  searchEl.addEventListener('input', () => { search = searchEl.value; renderList(); });

  const filtersEl = root.querySelector('[data-filters]');
  filtersEl.innerHTML = ['Todos', ...GRUPOS]
    .map(g => `<button class="chip" type="button" data-grupo="${g === 'Todos' ? '' : g}">${g}</button>`)
    .join('');
  filtersEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-grupo]');
    if (!btn) return;
    filtroGrupo = btn.dataset.grupo;
    filtersEl.querySelectorAll('.chip').forEach(c => c.classList.toggle('is-active', c === btn));
    renderList();
  });
  filtersEl.querySelector('.chip').classList.add('is-active');

  root.querySelector('[data-new]').addEventListener('click', () => openExerciseEditor(null));

  root.querySelector('[data-list]').addEventListener('click', async (e) => {
    const li = e.target.closest('[data-id]');
    if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest('[data-edit]')) {
      const ex = store.get().exercises.find(x => x.id === id);
      if (ex) openExerciseEditor(ex);
    } else if (e.target.closest('[data-del]')) {
      const ex = store.get().exercises.find(x => x.id === id);
      if (!ex) return;
      const ok = await confirmDialog(
        `Excluir "${ex.nome}"? Treinos que usam este exercício não serão alterados.`,
        { confirmText: 'Excluir', danger: true }
      );
      if (!ok) return;
      await db.del('exercises', id);
      await store.refresh('exercises');
      toast('Exercício excluído', { type: 'success' });
    }
  });

  store.subscribe(() => renderList());
  store.refresh('exercises');
}

function renderList() {
  if (!root) return;
  const listEl = root.querySelector('[data-list]');
  const emptyEl = root.querySelector('[data-empty]');
  const all = store.get().exercises || [];
  const norm = search.trim().toLowerCase();

  const items = all.filter(e =>
    (!filtroGrupo || e.grupo === filtroGrupo) &&
    (!norm ||
      e.nome.toLowerCase().includes(norm) ||
      (e.grupo || '').toLowerCase().includes(norm) ||
      (infoEscada(e) && `${infoEscada(e).escada.titulo} ${infoEscada(e).passo.nivel}`.toLowerCase().includes(norm)))
  );

  emptyEl.hidden = items.length > 0;
  emptyEl.innerHTML = all.length === 0
    ? 'Nenhum exercício cadastrado.<br/>Toque em <b>+ Novo</b> para começar.'
    : 'Nenhum exercício corresponde a esse filtro.';

  listEl.innerHTML = renderGrupos(items);
}

/** Agrupa por movimento (na ordem de progressão) e deixa os exercícios do usuário em "Outros". */
function renderGrupos(items) {
  const sorted = items.slice().sort(compararPorEscada);
  const grupos = [];
  for (const e of sorted) {
    const info = infoEscada(e);
    const key = info ? info.escada.key : '_outros';
    let g = grupos[grupos.length - 1];
    if (!g || g.key !== key) {
      g = { key, escada: info?.escada || null, itens: [] };
      grupos.push(g);
    }
    g.itens.push({ e, info });
  }

  return grupos.map(g => `
    <li class="ex-group">
      <div class="ex-group__head">
        <h3>${g.escada ? escapeHtml(g.escada.titulo) : 'Outros exercícios'}</h3>
        ${g.escada ? '<span class="ex-group__hint">1 = mais fácil → mais difícil</span>' : ''}
      </div>
      <ul class="space-y-2">
        ${g.itens.map(({ e, info }) => renderItem(e, info)).join('')}
      </ul>
    </li>
  `).join('');
}

function renderItem(e, info) {
  return `
    <li class="card list-row" data-id="${e.id}">
      ${info ? `<span class="step-num step-num--${nivelSlug(info.passo.nivel)}">${info.idx + 1}</span>` : ''}
      <button class="flex-1 min-w-0 text-left" type="button" data-edit>
        <p class="font-medium truncate">${escapeHtml(e.nome)}</p>
        <p class="text-xs text-muted mt-0.5 flex items-center gap-1.5 flex-wrap">
          ${info ? levelBadge(info) : `<span>${escapeHtml(e.grupo || '—')}</span>`}
          <span>${e.tipo === 'tempo' ? 'Tempo' : 'Repetições'}</span>
        </p>
      </button>
      <button class="icon-btn icon-btn--danger" type="button" data-del aria-label="Excluir">
        <svg viewBox="0 0 24 24" class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.7"
             stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12"/>
        </svg>
      </button>
    </li>
  `;
}

export function openExerciseEditor(existing = null) {
  return new Promise((resolve) => {
    const isEdit = !!existing;
    const data = existing || { nome: '', grupo: 'Peito', tipo: 'reps', notas: '' };

    let resolved = false;
    const done = (v) => { if (resolved) return; resolved = true; resolve(v); };

    const ctx = openSheet(`
      <div class="sheet__handle"></div>
      <header class="px-4 pb-2 flex items-center justify-between">
        <h2 class="text-lg font-semibold">${isEdit ? 'Editar exercício' : 'Novo exercício'}</h2>
        <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
      </header>
      <form class="px-4 pb-4 space-y-3" data-form novalidate>
        <label class="block">
          <span class="label">Nome *</span>
          <input class="input" name="nome" autocomplete="off" value="${escapeHtml(data.nome)}" />
        </label>
        <label class="block">
          <span class="label">Grupo muscular</span>
          <select class="input" name="grupo">
            ${GRUPOS.map(g => `<option ${g === data.grupo ? 'selected' : ''}>${g}</option>`).join('')}
          </select>
        </label>
        <div class="block">
          <span class="label">Tipo de execução</span>
          <div class="segmented">
            <label><input type="radio" name="tipo" value="reps" ${data.tipo !== 'tempo' ? 'checked' : ''}/><span>Repetições</span></label>
            <label><input type="radio" name="tipo" value="tempo" ${data.tipo === 'tempo' ? 'checked' : ''}/><span>Tempo</span></label>
          </div>
        </div>
        <label class="block">
          <span class="label">Notas (opcional)</span>
          <textarea class="input" name="notas" rows="2">${escapeHtml(data.notas || '')}</textarea>
        </label>
        <div class="flex gap-2 pt-2">
          <button type="button" class="btn btn-secondary flex-1" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary flex-1">Salvar</button>
        </div>
      </form>
    `, { onClose: () => done(null) });

    const form = ctx.el.querySelector('[data-form]');
    const nomeEl = form.elements.nome;

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const nome = nomeEl.value.trim();
      const grupo = form.elements.grupo.value;
      const tipo = form.elements.tipo.value;
      const notas = form.elements.notas.value.trim();

      if (!nome) {
        toast('Informe um nome para o exercício', { type: 'error' });
        nomeEl.focus();
        return;
      }

      // Unicidade case-insensitive via índice nomeLower
      const nomeLower = nome.toLowerCase();
      try {
        const dup = await db.queryByIndex('exercises', 'nomeLower', nomeLower);
        const conflicts = dup.filter(x => !existing || x.id !== existing.id);
        if (conflicts.length) {
          toast('Já existe um exercício com esse nome', { type: 'error' });
          nomeEl.focus();
          return;
        }
      } catch (err) {
        console.error('[exercises] uniqueness check', err);
      }

      const record = {
        id: existing?.id || newId(),
        nome,
        nomeLower,
        grupo,
        tipo,
        notas,
        criadoEm: existing?.criadoEm || new Date().toISOString(),
      };

      try {
        await db.put('exercises', record);
        await store.refresh('exercises');
        toast(isEdit ? 'Exercício atualizado' : 'Exercício criado', { type: 'success' });
        done(record);
        ctx.close();
      } catch (err) {
        console.error(err);
        toast('Não foi possível salvar o exercício', { type: 'error' });
      }
    });

    setTimeout(() => nomeEl.focus(), 90);
  });
}