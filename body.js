// body.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, openSheet, confirmDialog } from './ui.js';

// Ordem pensada para a grade de 2 colunas: lados esquerdo/direito ficam lado a lado
const MEASURES = [
  { key: 'bracoEsqCm', label: 'Braço esq.', color: '#a3e635' },
  { key: 'bracoDirCm', label: 'Braço dir.', color: '#22d3ee' },
  { key: 'coxaEsqCm',  label: 'Coxa esq.',  color: '#a78bfa' },
  { key: 'coxaDirCm',  label: 'Coxa dir.',  color: '#fb923c' },
  { key: 'ombroCm',    label: 'Ombro',      color: '#60a5fa' },
  { key: 'peitoCm',    label: 'Peito',      color: '#f472b6' },
  { key: 'cinturaCm',  label: 'Cintura',    color: '#fbbf24' },
  // Campos antigos (antes da separação por lado): só aparecem se houver dados
  { key: 'bracoCm',    label: 'Braço (sem lado)', color: '#93a1b3', legacy: true },
  { key: 'coxaCm',     label: 'Coxa (sem lado)',  color: '#cbd5e1', legacy: true },
];

/** Medidas a exibir: as atuais + as antigas que tenham algum registro. */
function visibleMeasures(records) {
  return MEASURES.filter(m => !m.legacy || records.some(r => typeof r[m.key] === 'number'));
}
/** Campos do formulário: os atuais + os antigos presentes no registro em edição. */
function formMeasures(rec) {
  return MEASURES.filter(m => !m.legacy || (rec && typeof rec[m.key] === 'number'));
}
const PERIODS = [30, 90, 180, 365];

let root = null;
let weightPeriod = 90;
let measuresPeriod = 90;
let measuresVisible = new Set(['cinturaCm', 'peitoCm', 'bracoEsqCm', 'bracoDirCm']);

/* ------------------------------------------------------------------ */
/*  Utilitários de data                                                */
/* ------------------------------------------------------------------ */

function dateKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}
function todayKey() { return dateKey(new Date()); }

function formatDateShort(key) {
  const [y, m, d] = key.split('-');
  return `${d}/${m}`;
}
function formatDateFull(key) {
  const [y, m, d] = key.split('-').map(Number);
  const months = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
  const now = new Date();
  const today = dateKey(now);
  if (key === today) return 'Hoje';
  const yest = new Date(now); yest.setDate(yest.getDate() - 1);
  if (key === dateKey(yest)) return 'Ontem';
  return `${d} ${months[m-1]} ${y}`;
}

/* ------------------------------------------------------------------ */
/*  Consultas locais (store)                                           */
/* ------------------------------------------------------------------ */

function findRecordByDate(key) {
  return (store.get().bodyMetrics || []).find(r => r.data === key) || null;
}

function weightRecords() {
  return (store.get().bodyMetrics || [])
    .filter(r => typeof r.pesoKg === 'number')
    .sort((a, b) => b.data.localeCompare(a.data));
}

function measureRecords() {
  return (store.get().bodyMetrics || [])
    .filter(r => MEASURES.some(m => typeof r[m.key] === 'number'))
    .sort((a, b) => b.data.localeCompare(a.data));
}

function filterByDays(records, days) {
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffKey = dateKey(cutoff);
  return records.filter(r => r.data >= cutoffKey);
}

function latestTwo(records, field) {
  const sorted = records
    .filter(r => typeof r[field] === 'number')
    .sort((a, b) => b.data.localeCompare(a.data));
  return { latest: sorted[0] || null, previous: sorted[1] || null };
}

/* ------------------------------------------------------------------ */
/*  Gráfico SVG (line chart simples)                                   */
/* ------------------------------------------------------------------ */

function renderChart(svgEl, series, opts = {}) {
  const W = 340, H = 150;
  const P = { top: 14, right: 12, bottom: 24, left: 36 };
  const innerW = W - P.left - P.right;
  const innerH = H - P.top - P.bottom;

  const allPoints = series.flatMap(s => s.points);
  if (!allPoints.length) {
    svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svgEl.innerHTML = `<text x="${W/2}" y="${H/2}" text-anchor="middle"
      style="fill:rgb(var(--c-muted))" font-size="11" font-family="system-ui">Sem dados no período</text>`;
    return;
  }

  const xs = allPoints.map(p => new Date(p.date + 'T00:00:00').getTime());
  const ys = allPoints.map(p => p.value);
  let xMin = Math.min(...xs), xMax = Math.max(...xs);
  if (xMin === xMax) { xMin -= 86400000; xMax += 86400000; }
  let yMin = Math.min(...ys), yMax = Math.max(...ys);
  const yPad = Math.max((yMax - yMin) * 0.15, 0.5);
  yMin -= yPad; yMax += yPad;

  const xScale = t => P.left + ((t - xMin) / (xMax - xMin)) * innerW;
  const yScale = v => P.top + innerH - ((v - yMin) / (yMax - yMin)) * innerH;

  let out = '';

  // Grid horizontal + labels Y
  for (let i = 0; i <= 3; i++) {
    const y = P.top + (innerH / 3) * i;
    const v = yMax - ((yMax - yMin) / 3) * i;
    out += `<line x1="${P.left}" x2="${W - P.right}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"
            style="stroke:rgb(var(--c-line))" stroke-width="1" />`;
    out += `<text x="${P.left - 4}" y="${(y + 3).toFixed(1)}" text-anchor="end"
            style="fill:rgb(var(--c-muted))" font-size="9" font-family="system-ui">${v.toFixed(1)}</text>`;
  }

  // Labels X (início / meio / fim)
  const xLabels = [xMin, (xMin + xMax) / 2, xMax];
  for (const t of xLabels) {
    const x = xScale(t);
    const d = new Date(t);
    const label = `${d.getDate()}/${d.getMonth()+1}`;
    out += `<text x="${x.toFixed(1)}" y="${H - 6}" text-anchor="middle"
            style="fill:rgb(var(--c-muted))" font-size="9" font-family="system-ui">${label}</text>`;
  }

  // Séries
  for (const s of series) {
    if (!s.points.length) continue;
    const sorted = [...s.points].sort((a, b) => a.date.localeCompare(b.date));
    const d = sorted.map((p, i) => {
      const x = xScale(new Date(p.date + 'T00:00:00').getTime());
      const y = yScale(p.value);
      return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
    }).join(' ');
    out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round" />`;
    for (const p of sorted) {
      const x = xScale(new Date(p.date + 'T00:00:00').getTime());
      const y = yScale(p.value);
      out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.5" fill="${s.color}" />`;
    }
  }

  svgEl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svgEl.innerHTML = out;
}

/* ------------------------------------------------------------------ */
/*  Formatação de delta                                                */
/* ------------------------------------------------------------------ */

function formatDelta(delta, unit = '') {
  if (delta == null || Math.abs(delta) < 0.05) {
    return `<span class="delta delta--neutral">—</span>`;
  }
  const arrow = delta > 0 ? '↑' : '↓';
  const cls = delta > 0 ? 'delta--up' : 'delta--down';
  return `<span class="delta ${cls}">${arrow} ${Math.abs(delta).toFixed(1)}${unit}</span>`;
}

/* ------------------------------------------------------------------ */
/*  Montagem da tela                                                   */
/* ------------------------------------------------------------------ */

export async function mountBody(section) {
  root = section;

  if (!section.dataset.ready) {
    section.innerHTML = `
      <header class="screen-header">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Acompanhamento</p>
        <h1 class="text-2xl font-semibold tracking-tight">Corpo</h1>
      </header>

      <div class="px-4 space-y-6 pb-4">

        <!-- ============ PESO ============ -->
        <section data-weight-section>
          <div class="section-title">
            <h2>Peso</h2>
            <button class="btn btn-ghost text-sm" type="button" data-add-weight>+ Registrar</button>
          </div>

          <div class="card">
            <div class="weight-current" data-weight-current>
              <span class="weight-value">—</span>
              <span class="weight-unit">kg</span>
              <span data-weight-delta></span>
            </div>
            <div class="chip-row mt-3" data-period-weight>
              ${PERIODS.map(d => `
                <button class="chip ${d === weightPeriod ? 'is-active' : ''}" type="button"
                        data-days="${d}">${d}d</button>
              `).join('')}
            </div>
            <svg class="chart" data-weight-chart></svg>
          </div>

          <ul data-weight-history class="space-y-2 mt-3"></ul>
          <p data-weight-empty class="empty-state" hidden>
            Nenhum peso registrado ainda.<br/>Toque em <b>+ Registrar</b> para acompanhar sua evolução.
          </p>
        </section>

        <!-- ============ MEDIDAS ============ -->
        <section data-measures-section>
          <div class="section-title">
            <h2>Medidas</h2>
            <button class="btn btn-ghost text-sm" type="button" data-add-measures>+ Registrar</button>
          </div>

          <div class="measure-grid" data-measures-grid></div>

          <div class="card mt-3">
            <div class="chip-row" data-measures-toggles></div>
            <div class="chip-row mt-2" data-period-measures>
              ${PERIODS.map(d => `
                <button class="chip ${d === measuresPeriod ? 'is-active' : ''}" type="button"
                        data-days="${d}">${d}d</button>
              `).join('')}
            </div>
            <svg class="chart" data-measures-chart></svg>
          </div>

          <ul data-measures-history class="space-y-2 mt-3"></ul>
          <p data-measures-empty class="empty-state" hidden>
            Nenhuma medida registrada ainda.<br/>Registre braços, coxas, peito, cintura… só o que quiser.
          </p>
        </section>
      </div>
    `;

    // Peso: registrar
    section.querySelector('[data-add-weight]')
      .addEventListener('click', () => openWeightSheet(null));

    // Peso: período
    section.querySelector('[data-period-weight]').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-days]');
      if (!btn) return;
      weightPeriod = Number(btn.dataset.days);
      section.querySelectorAll('[data-period-weight] .chip').forEach(c =>
        c.classList.toggle('is-active', c === btn));
      renderWeightSection();
    });

    // Peso: histórico
    section.querySelector('[data-weight-history]').addEventListener('click', async (e) => {
      const li = e.target.closest('[data-date]');
      if (!li) return;
      const date = li.dataset.date;
      if (e.target.closest('[data-edit-weight]')) {
        const rec = findRecordByDate(date);
        if (rec) openWeightSheet(rec);
      } else if (e.target.closest('[data-del-weight]')) {
        const ok = await confirmDialog(
          `Excluir o peso de ${formatDateFull(date)}?`,
          { confirmText: 'Excluir', danger: true }
        );
        if (!ok) return;
        await removeFieldFromRecord(date, 'pesoKg');
      }
    });

    // Medidas: registrar
    section.querySelector('[data-add-measures]')
      .addEventListener('click', () => openMeasuresSheet(null));

    // Medidas: toggles de quais linhas mostrar
    section.querySelector('[data-measures-toggles]').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-measure]');
      if (!btn) return;
      const key = btn.dataset.measure;
      if (measuresVisible.has(key)) measuresVisible.delete(key);
      else measuresVisible.add(key);
      renderMeasuresSection();
    });

    // Medidas: período
    section.querySelector('[data-period-measures]').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-days]');
      if (!btn) return;
      measuresPeriod = Number(btn.dataset.days);
      section.querySelectorAll('[data-period-measures] .chip').forEach(c =>
        c.classList.toggle('is-active', c === btn));
      renderMeasuresSection();
    });

    // Medidas: histórico
    section.querySelector('[data-measures-history]').addEventListener('click', async (e) => {
      const li = e.target.closest('[data-date]');
      if (!li) return;
      const date = li.dataset.date;
      if (e.target.closest('[data-edit-measures]')) {
        const rec = findRecordByDate(date);
        if (rec) openMeasuresSheet(rec);
      } else if (e.target.closest('[data-del-measures]')) {
        const ok = await confirmDialog(
          `Excluir as medidas de ${formatDateFull(date)}?`,
          { confirmText: 'Excluir', danger: true }
        );
        if (!ok) return;
        await removeAllMeasureFields(date);
      }
    });

    section.dataset.ready = '1';
  }

  await store.refresh('bodyMetrics');

  if (!section.dataset.subscribed) {
    store.subscribe(() => renderAll());
    section.dataset.subscribed = '1';
  }

  renderAll();
}

function renderAll() {
  if (!root) return;
  renderWeightSection();
  renderMeasuresSection();
}

/* ------------------------------------------------------------------ */
/*  Seção Peso                                                         */
/* ------------------------------------------------------------------ */

function renderWeightSection() {
  if (!root) return;
  const records = weightRecords();

  // Cartão atual
  const { latest, previous } = latestTwo(records, 'pesoKg');
  const curEl = root.querySelector('[data-weight-current]');
  const deltaEl = root.querySelector('[data-weight-delta]');
  if (latest) {
    curEl.querySelector('.weight-value').textContent = latest.pesoKg.toFixed(1);
    deltaEl.innerHTML = previous
      ? formatDelta(latest.pesoKg - previous.pesoKg, ' kg')
      : `<span class="delta delta--neutral">—</span>`;
  } else {
    curEl.querySelector('.weight-value').textContent = '—';
    deltaEl.innerHTML = `<span class="delta delta--neutral">—</span>`;
  }

  // Gráfico
  const inPeriod = filterByDays(records, weightPeriod).slice().reverse();
  renderChart(root.querySelector('[data-weight-chart]'), [{
    color: '#a3e635',
    points: inPeriod.map(r => ({ date: r.data, value: r.pesoKg })),
  }]);

  // Histórico
  const histEl = root.querySelector('[data-weight-history]');
  const emptyEl = root.querySelector('[data-weight-empty]');
  emptyEl.hidden = records.length > 0;

  histEl.innerHTML = records.slice(0, 60).map(r => {
    const idx = records.findIndex(x => x.id === r.id);
    const prev = records[idx + 1];
    const d = prev ? r.pesoKg - prev.pesoKg : null;
    return `
      <li class="list-row card" data-date="${r.data}">
        <div class="min-w-0 flex-1">
          <p class="font-medium">${formatDateFull(r.data)}</p>
          <p class="text-sm text-muted mt-0.5">
            <span class="tabular-nums">${r.pesoKg.toFixed(1)} kg</span>
            ${d != null ? ' ' + formatDelta(d, ' kg') : ''}
          </p>
        </div>
        <button class="icon-btn" type="button" data-edit-weight aria-label="Editar">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 20h4L20 8l-4-4L4 16v4z"/>
          </svg>
        </button>
        <button class="icon-btn icon-btn--danger" type="button" data-del-weight aria-label="Excluir">
          <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12"/>
          </svg>
        </button>
      </li>
    `;
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  Seção Medidas                                                      */
/* ------------------------------------------------------------------ */

function renderMeasuresSection() {
  if (!root) return;
  const records = measureRecords();

  // Cartões por medida
  const shown = visibleMeasures(records);
  const gridEl = root.querySelector('[data-measures-grid]');
  gridEl.innerHTML = shown.map(m => {
    const { latest, previous } = latestTwo(records, m.key);
    const val = latest ? latest[m.key].toFixed(1) : '—';
    const delta = (latest && previous) ? latest[m.key] - previous[m.key] : null;
    return `
      <div class="measure-card">
        <span class="measure-card__label">
          <span class="measure-dot" style="background:${m.color}"></span>
          ${m.label}
        </span>
        <span class="measure-card__value">
          ${val}<span class="measure-card__unit">cm</span>
        </span>
        <span class="measure-card__delta">${formatDelta(delta)}</span>
      </div>
    `;
  }).join('');

  // Toggles
  const togEl = root.querySelector('[data-measures-toggles]');
  togEl.innerHTML = shown.map(m => `
    <button class="chip ${measuresVisible.has(m.key) ? 'is-active' : ''}" type="button"
            data-measure="${m.key}">
      <span class="measure-dot" style="background:${m.color}; margin-right:6px;"></span>
      ${m.label}
    </button>
  `).join('');

  // Gráfico comparativo
  const inPeriod = filterByDays(records, measuresPeriod).slice().reverse();
  const series = shown
    .filter(m => measuresVisible.has(m.key))
    .map(m => ({
      color: m.color,
      points: inPeriod
        .filter(r => typeof r[m.key] === 'number')
        .map(r => ({ date: r.data, value: r[m.key] })),
    }));
  renderChart(root.querySelector('[data-measures-chart]'), series);

  // Histórico
  const histEl = root.querySelector('[data-measures-history]');
  const emptyEl = root.querySelector('[data-measures-empty]');
  emptyEl.hidden = records.length > 0;

  histEl.innerHTML = records.slice(0, 60).map(r => {
    const present = MEASURES.filter(m => typeof r[m.key] === 'number');
    const parts = present.map(m => `
      <span class="measure-pill">
        <span class="measure-dot" style="background:${m.color}"></span>
        ${m.label} ${r[m.key].toFixed(1)}
      </span>
    `).join('');
    return `
      <li class="card" data-date="${r.data}">
        <div class="flex items-center justify-between gap-2">
          <p class="font-medium text-sm">${formatDateFull(r.data)}</p>
          <div class="flex items-center gap-1">
            <button class="icon-btn" type="button" data-edit-measures aria-label="Editar">
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
                   stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 20h4L20 8l-4-4L4 16v4z"/>
              </svg>
            </button>
            <button class="icon-btn icon-btn--danger" type="button" data-del-measures aria-label="Excluir">
              <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2"
                   stroke-linecap="round" stroke-linejoin="round">
                <path d="M4 7h16M9 7V5h6v2M6 7l1 12h10l1-12"/>
              </svg>
            </button>
          </div>
        </div>
        <div class="measure-pills mt-2">${parts || '<span class="text-xs text-muted">—</span>'}</div>
      </li>
    `;
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  Sheet: registrar / editar peso                                     */
/* ------------------------------------------------------------------ */

function openWeightSheet(existing) {
  const isEdit = !!existing;
  const initialDate = existing?.data || todayKey();
  const initialValue = existing?.pesoKg != null ? existing.pesoKg.toFixed(1) : '';

  let resolved = false;
  const done = (v) => { if (!resolved) { resolved = true; return v; } };

  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <header class="px-4 pb-2 flex items-center justify-between">
      <h2 class="text-lg font-semibold">${isEdit ? 'Editar peso' : 'Registrar peso'}</h2>
      <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
    </header>
    <form class="px-4 pb-4 space-y-3" data-form novalidate>
      <label class="block">
        <span class="label">Data</span>
        <input class="input" name="data" type="date" value="${initialDate}" max="${todayKey()}" />
      </label>
      <label class="block">
        <span class="label">Peso (kg)</span>
        <input class="input" name="peso" type="number" inputmode="decimal"
               min="20" max="400" step="0.1" placeholder="Ex.: 75.5" value="${initialValue}" />
      </label>
      <p class="note-hidden" data-existing-note hidden></p>
      <div class="flex gap-2 pt-2">
        <button type="button" class="btn btn-secondary flex-1" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary flex-1">Salvar</button>
      </div>
    </form>
  `);

  const form = ctx.el.querySelector('[data-form]');
  const dateEl = form.elements.data;
  const pesoEl = form.elements.peso;
  const noteEl = ctx.el.querySelector('[data-existing-note]');

  function refreshExistingNote() {
    const rec = findRecordByDate(dateEl.value);
    if (rec && typeof rec.pesoKg === 'number' && (!isEdit || rec.data !== existing?.data)) {
      noteEl.hidden = false;
      noteEl.textContent = `Já existe: ${rec.pesoKg.toFixed(1)} kg. Ao salvar, será substituído.`;
      if (!pesoEl.value) pesoEl.value = rec.pesoKg.toFixed(1);
    } else if (rec && typeof rec.pesoKg === 'number' && isEdit && rec.data === existing.data) {
      noteEl.hidden = false;
      noteEl.textContent = `Editando registro de ${formatDateFull(rec.data)}.`;
    } else {
      noteEl.hidden = true;
    }
  }
  refreshExistingNote();
  dateEl.addEventListener('change', refreshExistingNote);

  setTimeout(() => { (pesoEl.value ? pesoEl : pesoEl).focus(); }, 90);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const date = dateEl.value;
    const raw = pesoEl.value.trim();
    if (!date) { toast('Escolha uma data', { type: 'error' }); return; }
    if (!raw) { toast('Informe o peso', { type: 'error' }); pesoEl.focus(); return; }
    const value = Math.round(Number(raw) * 10) / 10;
    if (!isFinite(value) || value <= 0) {
      toast('Peso inválido', { type: 'error' }); pesoEl.focus(); return;
    }

    try {
      const existingRec = findRecordByDate(date);
      if (existingRec) {
        existingRec.pesoKg = value;
        await db.put('bodyMetrics', existingRec);
      } else {
        await db.put('bodyMetrics', { id: newId(), data: date, pesoKg: value });
      }
      await store.refresh('bodyMetrics');
      toast('Peso salvo', { type: 'success' });
      ctx.close();
      done(true);
    } catch (err) {
      console.error('[body] save weight', err);
      toast('Não foi possível salvar', { type: 'error' });
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Sheet: registrar / editar medidas                                  */
/* ------------------------------------------------------------------ */

function openMeasuresSheet(existing) {
  const fields = formMeasures(existing);
  const isEdit = !!existing;
  const initialDate = existing?.data || todayKey();

  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <header class="px-4 pb-2 flex items-center justify-between">
      <h2 class="text-lg font-semibold">${isEdit ? 'Editar medidas' : 'Registrar medidas'}</h2>
      <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
    </header>
    <form class="sheet__scroll px-4 pb-4 space-y-3" data-form novalidate>
      <label class="block">
        <span class="label">Data</span>
        <input class="input" name="data" type="date" value="${initialDate}" max="${todayKey()}" />
      </label>
      <div class="grid grid-cols-2 gap-3">
        ${fields.map(m => `
          <label class="block">
            <span class="label">${m.label} (cm)</span>
            <input class="input" name="${m.key}" type="number" inputmode="decimal"
                   min="0" max="300" step="0.1" placeholder="—"
                   value="${existing && typeof existing[m.key] === 'number' ? existing[m.key].toFixed(1) : ''}" />
          </label>
        `).join('')}
      </div>
      <p class="note-hidden" data-existing-note hidden></p>
      <div class="flex gap-2 pt-2">
        <button type="button" class="btn btn-secondary flex-1" data-close>Cancelar</button>
        <button type="submit" class="btn btn-primary flex-1">Salvar</button>
      </div>
    </form>
  `);

  const form = ctx.el.querySelector('[data-form]');
  const dateEl = form.elements.data;
  const noteEl = ctx.el.querySelector('[data-existing-note]');

  function fillFromExisting() {
    const rec = findRecordByDate(dateEl.value);
    if (!rec) { noteEl.hidden = true; return; }
    const hasAny = MEASURES.some(m => typeof rec[m.key] === 'number');
    if (!hasAny) { noteEl.hidden = true; return; }
    noteEl.hidden = false;
    noteEl.textContent = `Já existe um registro neste dia. Ao salvar, será substituído.`;
    for (const m of fields) {
      const input = form.elements[m.key];
      if (!input.value && typeof rec[m.key] === 'number') {
        input.value = rec[m.key].toFixed(1);
      }
    }
  }
  // Só preenche na edição inicial; na troca de data o usuário decide
  if (isEdit) fillFromExisting();
  dateEl.addEventListener('change', fillFromExisting);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const date = dateEl.value;
    if (!date) { toast('Escolha uma data', { type: 'error' }); return; }

    const values = {};
    for (const m of fields) {
      const raw = form.elements[m.key].value.trim();
      values[m.key] = raw === '' ? null : Math.round(Number(raw) * 10) / 10;
    }
    const hasAny = Object.values(values).some(v => typeof v === 'number' && v > 0);
    if (!hasAny) {
      toast('Preencha ao menos uma medida', { type: 'error' });
      return;
    }

    try {
      const existingRec = findRecordByDate(date);
      let target;
      if (existingRec) {
        target = existingRec;
      } else {
        target = { id: newId(), data: date };
      }
      for (const m of fields) {
        if (values[m.key] == null) delete target[m.key];
        else target[m.key] = values[m.key];
      }
      // Se não restar nenhum campo, apaga
      const remaining = Object.keys(target).filter(k => !['id', 'data'].includes(k));
      if (remaining.length === 0) {
        await db.del('bodyMetrics', target.id);
      } else {
        await db.put('bodyMetrics', target);
      }
      await store.refresh('bodyMetrics');
      toast('Medidas salvas', { type: 'success' });
      ctx.close();
    } catch (err) {
      console.error('[body] save measures', err);
      toast('Não foi possível salvar', { type: 'error' });
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Remoções parciais                                                  */
/* ------------------------------------------------------------------ */

async function removeFieldFromRecord(date, field) {
  const rec = findRecordByDate(date);
  if (!rec) return;
  delete rec[field];
  const others = Object.keys(rec).filter(k => !['id', 'data'].includes(k));
  try {
    if (others.length === 0) await db.del('bodyMetrics', rec.id);
    else await db.put('bodyMetrics', rec);
    await store.refresh('bodyMetrics');
    toast('Registro excluído', { type: 'success' });
  } catch (err) {
    console.error('[body] delete field', err);
    toast('Não foi possível excluir', { type: 'error' });
  }
}

async function removeAllMeasureFields(date) {
  const rec = findRecordByDate(date);
  if (!rec) return;
  for (const m of MEASURES) delete rec[m.key];
  const others = Object.keys(rec).filter(k => !['id', 'data'].includes(k));
  try {
    if (others.length === 0) await db.del('bodyMetrics', rec.id);
    else await db.put('bodyMetrics', rec);
    await store.refresh('bodyMetrics');
    toast('Medidas excluídas', { type: 'success' });
  } catch (err) {
    console.error('[body] delete measures', err);
    toast('Não foi possível excluir', { type: 'error' });
  }
}