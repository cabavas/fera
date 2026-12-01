// exercise-picker.js
import { db } from './db.js';
import { escapeHtml, openSheet, levelBadge } from './ui.js';
import { infoEscada, compararPorEscada } from './seed.js';

export function openExercisePicker({ excludeIds = [], title = 'Escolher exercício' } = {}) {
  return new Promise(async (resolve) => {
    let resolved = false;
    const done = (v) => { if (resolved) return; resolved = true; resolve(v); };

    let all = await db.getAll('exercises');
    all.sort(compararPorEscada);
    const excluded = new Set(excludeIds);

    const ctx = openSheet(`
      <div class="sheet__handle"></div>
      <header class="px-4 pb-2 flex items-center justify-between">
        <h2 class="text-lg font-semibold">${escapeHtml(title)}</h2>
        <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
      </header>
      <div class="px-4 pb-3">
        <input class="input" type="search" placeholder="Buscar por nome ou grupo…" data-search />
      </div>
      <ul class="picker-list" data-list></ul>
      <div class="px-4 py-3" style="border-top:1px solid rgb(var(--c-line))">
        <button class="btn btn-secondary w-full" type="button" data-new>+ Criar novo exercício</button>
      </div>
    `, { onClose: () => done(null) });

    const listEl = ctx.el.querySelector('[data-list]');
    const searchEl = ctx.el.querySelector('[data-search]');

    function render() {
      const q = searchEl.value.trim().toLowerCase();
      const items = all.filter(e =>
        !excluded.has(e.id) &&
        (!q ||
          e.nome.toLowerCase().includes(q) ||
          (e.grupo || '').toLowerCase().includes(q) ||
          (infoEscada(e) && `${infoEscada(e).escada.titulo} ${infoEscada(e).passo.nivel}`.toLowerCase().includes(q)))
      );
      if (!items.length) {
        listEl.innerHTML = `
          <li class="empty-state" style="padding:20px 0">
            ${all.length ? 'Nenhum resultado.' : 'Nenhum exercício cadastrado ainda.'}
          </li>`;
        return;
      }
      let lastKey = null;
      listEl.innerHTML = items.map(e => {
        const info = infoEscada(e);
        const key = info ? info.escada.key : '_outros';
        const head = key !== lastKey
          ? `<li class="picker-head">${info
              ? `${escapeHtml(info.escada.titulo)} <span>· do mais fácil ao mais difícil</span>`
              : 'Outros exercícios'}</li>`
          : '';
        lastKey = key;
        return `${head}
        <li>
          <button class="picker-item" type="button" data-id="${e.id}">
            ${info ? `<span class="step-num step-num--sm">${info.idx + 1}</span>` : ''}
            <span class="picker-item__name">${escapeHtml(e.nome)}</span>
            ${info ? levelBadge(info) : `<span class="chip chip--static">${escapeHtml(e.grupo || '—')}</span>`}
            ${e.tipo === 'tempo' ? '<span class="chip chip--static">Tempo</span>' : ''}
          </button>
        </li>`;
      }).join('');
      listEl.querySelectorAll('[data-id]').forEach(btn => {
        btn.addEventListener('click', () => {
          const ex = all.find(e => e.id === btn.dataset.id) || null;
          done(ex);
          ctx.close();
        });
      });
    }
    render();
    searchEl.addEventListener('input', render);

    ctx.el.querySelector('[data-new]').addEventListener('click', async () => {
      const { openExerciseEditor } = await import('./exercises.js');
      const created = await openExerciseEditor(null);
      if (created) {
        all = await db.getAll('exercises');
        all.sort(compararPorEscada);
        render();
      }
    });

    setTimeout(() => searchEl.focus(), 90);
  });
}