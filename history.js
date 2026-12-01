// history.js
import { db } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, openSheet, confirmDialog } from './ui.js';

const MONTHS_PT = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho',
                   'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const WEEKDAYS_PT = ['D','S','T','Q','Q','S','S'];

let root = null;
let viewMode = 'list';            // 'list' | 'calendar'
let filterWorkoutId = null;       // null = todos
let filterMonth = null;           // 'YYYY-MM' | null
let calendarCursor = null;        // { year, month (1-12) }
let expandedSessionId = null;

/* ------------------------------------------------------------------ */
/*  Utilitários de data                                                */
/* ------------------------------------------------------------------ */

function ymd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function parseDate(iso) { return iso ? new Date(iso) : null; }

function formatDateFull(iso) {
  const d = parseDate(iso);
  if (!d) return '—';
  const today = new Date(); today.setHours(0,0,0,0);
  const target = new Date(d); target.setHours(0,0,0,0);
  const diff = Math.round((today - target) / 86400000);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = MONTHS_PT[d.getMonth()].slice(0,3).toLowerCase();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  if (diff === 0) return `Hoje · ${hh}:${min}`;
  if (diff === 1) return `Ontem · ${hh}:${min}`;
  return `${dd} ${mm} ${d.getFullYear()} · ${hh}:${min}`;
}
function formatDayTitle(dayKey) {
  const [y, m, d] = dayKey.split('-').map(Number);
  return `${d} de ${MONTHS_PT[m-1]} de ${y}`;
}
function formatDuration(ms) {
  if (!ms || ms < 1000) return '';
  const total = Math.floor(ms / 1000);
  if (total >= 3600) {
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return `${h}h ${m}min`;
  }
  const m = Math.floor(total / 60);
  return m > 0 ? `${m}min` : `${total}s`;
}

/* ------------------------------------------------------------------ */
/*  Cálculos                                                           */
/* ------------------------------------------------------------------ */

function sessionTotals(session) {
  let sets = 0, reps = 0, tempoSeg = 0;
  for (const ent of session.entries || []) {
    sets += ent.sets?.length || 0;
    for (const s of ent.sets || []) {
      if ('tempoSeg' in s) tempoSeg += s.tempoSeg || 0;
      else reps += s.reps || 0;
    }
  }
  return { sets, reps, tempoSeg };
}

function uniqueDaysTrained() {
  const set = new Set();
  for (const s of store.get().sessions || []) {
    const d = parseDate(s.data);
    if (d) set.add(ymd(d));
  }
  return set;
}

function computeStreak() {
  const days = uniqueDaysTrained();
  if (!days.size) return 0;
  let streak = 0;
  const cursor = new Date();
  cursor.setHours(0,0,0,0);
  if (!days.has(ymd(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (days.has(ymd(cursor))) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function sessionsForDay(dayKey) {
  return (store.get().sessions || []).filter(s => {
    const d = parseDate(s.data);
    return d && ymd(d) === dayKey;
  });
}

/* ------------------------------------------------------------------ */
/*  Montagem                                                           */
/* ------------------------------------------------------------------ */

export async function mountHistory(section) {
  root = section;

  if (!calendarCursor) {
    const now = new Date();
    calendarCursor = { year: now.getFullYear(), month: now.getMonth() + 1 };
  }

  if (!section.dataset.ready) {
    section.innerHTML = `
      <header class="screen-header">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Evolução</p>
        <h1 class="text-2xl font-semibold tracking-tight">Histórico</h1>
        <p class="text-sm text-muted mt-1" data-year-line>—</p>
      </header>

      <div class="px-4 space-y-3">
        <div class="stat-strip" data-stats>
          <div class="stat-block">
            <span class="stat-block__value" data-stat-year>0</span>
            <span class="stat-block__label">treinos em <span data-stat-year-label>—</span></span>
          </div>
          <div class="stat-block">
            <span class="stat-block__value" data-stat-streak>0</span>
            <span class="stat-block__label">dias seguidos</span>
          </div>
          <div class="stat-block">
            <span class="stat-block__value" data-stat-month-sets>0</span>
            <span class="stat-block__label">séries no mês</span>
          </div>
        </div>

        <div class="view-switch" data-view-switch>
          <button class="view-switch__btn is-active" data-view="list" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                 stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>
            </svg>
            Lista
          </button>
          <button class="view-switch__btn" data-view="calendar" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                 stroke-linecap="round" stroke-linejoin="round">
              <rect x="3.5" y="5" width="17" height="15" rx="2.5"/>
              <path d="M3.5 10h17M8 3v4M16 3v4"/>
            </svg>
            Calendário
          </button>
        </div>

        <div data-list-view>
          <div class="chip-row" data-filters-month></div>
          <div class="chip-row mt-2" data-filters-workout></div>
          <ul id="session-list" class="space-y-2 mt-3"></ul>
          <p id="session-empty" class="empty-state" hidden>
            Nenhuma sessão registrada neste período.
          </p>
        </div>

        <div data-calendar-view hidden>
          <div class="card">
            <div class="cal-header">
              <button class="icon-btn" data-cal-prev type="button" aria-label="Mês anterior">‹</button>
              <h2 class="font-semibold text-base" data-cal-title>—</h2>
              <button class="icon-btn" data-cal-next type="button" aria-label="Próximo mês">›</button>
            </div>
            <div class="cal-grid cal-grid--head" data-cal-head></div>
            <div class="cal-grid" data-cal-grid></div>
            <p class="text-[11px] text-muted text-center mt-3">
              Toque em um dia treinado para ver as sessões.
            </p>
          </div>
        </div>
      </div>
    `;

    // Troca de view
    section.querySelector('[data-view-switch]').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view]');
      if (!btn) return;
      viewMode = btn.dataset.view;
      updateViewVisibility();
      if (viewMode === 'calendar') renderCalendar();
    });

    // Navegação do calendário
    section.querySelector('[data-cal-prev]').addEventListener('click', () => {
      calendarCursor.month--;
      if (calendarCursor.month < 1) { calendarCursor.month = 12; calendarCursor.year--; }
      renderCalendar();
    });
    section.querySelector('[data-cal-next]').addEventListener('click', () => {
      calendarCursor.month++;
      if (calendarCursor.month > 12) { calendarCursor.month = 1; calendarCursor.year++; }
      renderCalendar();
    });

    // Cliques na lista
    section.querySelector('[data-list-view]').addEventListener('click', async (e) => {
      const mBtn = e.target.closest('[data-filter-month]');
      if (mBtn) {
        filterMonth = mBtn.dataset.filterMonth || null;
        renderFilters();
        renderList();
        return;
      }
      const wBtn = e.target.closest('[data-filter-workout]');
      if (wBtn) {
        filterWorkoutId = wBtn.dataset.filterWorkout || null;
        renderFilters();
        renderList();
        return;
      }
      const head = e.target.closest('[data-session-toggle]');
      if (head) {
        const id = head.dataset.sessionToggle;
        expandedSessionId = expandedSessionId === id ? null : id;
        renderList();
        return;
      }
      const del = e.target.closest('[data-del-session]');
      if (del) {
        const id = del.dataset.delSession;
        const ok = await confirmDialog(
          'Excluir esta sessão do histórico?',
          { confirmText: 'Excluir', danger: true }
        );
        if (!ok) return;
        await db.del('sessions', id);
        await store.refresh('sessions');
        toast('Sessão excluída', { type: 'success' });
        return;
      }
    });

    // Clique em dia do calendário
    section.querySelector('[data-calendar-view]').addEventListener('click', (e) => {
      const cell = e.target.closest('[data-day]');
      if (!cell || cell.disabled) return;
      openDayDetails(cell.dataset.day);
    });

    section.dataset.ready = '1';
  }

  await Promise.all(['sessions', 'workouts', 'exercises'].map(n => store.refresh(n)));

  updateViewVisibility();
  renderAll();
  store.subscribe(() => renderAll());
}

function updateViewVisibility() {
  if (!root) return;
  const listView = root.querySelector('[data-list-view]');
  const calView  = root.querySelector('[data-calendar-view]');
  if (viewMode === 'calendar') { listView.hidden = true;  calView.hidden = false; }
  else                         { listView.hidden = false; calView.hidden = true;  }
  root.querySelectorAll('[data-view]').forEach(b =>
    b.classList.toggle('is-active', b.dataset.view === viewMode)
  );
}

function renderAll() {
  if (!root) return;
  renderStats();
  renderFilters();
  renderList();
  renderCalendar();
}

/* ------------------------------------------------------------------ */
/*  Stats                                                              */
/* ------------------------------------------------------------------ */

function renderStats() {
  const sessions = store.get().sessions || [];
  const now = new Date();
  const year = now.getFullYear();
  const prevYear = year - 1;
  const month = now.getMonth() + 1;

  let yearCount = 0, prevYearCount = 0, monthSets = 0;
  for (const s of sessions) {
    const d = parseDate(s.data);
    if (!d) continue;
    const y = d.getFullYear();
    if (y === year) yearCount++;
    else if (y === prevYear) prevYearCount++;
    if (y === year && (d.getMonth() + 1) === month) {
      monthSets += sessionTotals(s).sets;
    }
  }

  const streak = computeStreak();

  root.querySelector('[data-stat-year]').textContent = yearCount;
  root.querySelector('[data-stat-year-label]').textContent = year;
  root.querySelector('[data-stat-streak]').textContent = streak;
  root.querySelector('[data-stat-month-sets]').textContent = monthSets;

  let txt = `${yearCount} treino${yearCount === 1 ? '' : 's'} em ${year}`;
  if (prevYearCount > 0) {
    const diff = yearCount - prevYearCount;
    const pct = Math.round((diff / prevYearCount) * 100);
    const sign = diff > 0 ? '+' : '';
    txt += ` · ${sign}${pct}% vs ${prevYear}`;
  }
  root.querySelector('[data-year-line]').textContent = txt;
}

/* ------------------------------------------------------------------ */
/*  Filtros                                                            */
/* ------------------------------------------------------------------ */

function renderFilters() {
  // Meses (últimos 12 que possuem sessões + mês atual)
  const monthEl = root.querySelector('[data-filters-month]');
  const sessions = store.get().sessions || [];
  const now = new Date();
  const monthSet = new Set();
  monthSet.add(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`);
  for (const s of sessions) {
    const d = parseDate(s.data);
    if (d) monthSet.add(`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`);
  }
  const months = Array.from(monthSet).sort().reverse().slice(0, 12);

  monthEl.innerHTML = [
    `<button class="chip ${!filterMonth ? 'is-active' : ''}" type="button" data-filter-month="">Todos</button>`,
    ...months.map(key => {
      const [y, m] = key.split('-');
      const label = `${MONTHS_PT[Number(m)-1].slice(0,3)} ${y}`;
      return `<button class="chip ${filterMonth === key ? 'is-active' : ''}" type="button" data-filter-month="${key}">${label}</button>`;
    })
  ].join('');

  // Treinos
  const workoutEl = root.querySelector('[data-filters-workout]');
  const workouts = store.get().workouts || [];
  workoutEl.innerHTML = [
    `<button class="chip ${!filterWorkoutId ? 'is-active' : ''}" type="button" data-filter-workout="">Todos os treinos</button>`,
    ...workouts.map(w => `
      <button class="chip ${filterWorkoutId === w.id ? 'is-active' : ''}"
              type="button" data-filter-workout="${w.id}">${escapeHtml(w.nome)}</button>
    `)
  ].join('');
}

/* ------------------------------------------------------------------ */
/*  Lista                                                              */
/* ------------------------------------------------------------------ */

function renderList() {
  const listEl = root.querySelector('#session-list');
  const emptyEl = root.querySelector('#session-empty');
  const sessions = (store.get().sessions || []).slice();

  let filtered = sessions;
  if (filterWorkoutId) filtered = filtered.filter(s => s.workoutId === filterWorkoutId);
  if (filterMonth) {
    filtered = filtered.filter(s => {
      const d = parseDate(s.data);
      return d && `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` === filterMonth;
    });
  }
  filtered.sort((a, b) => (b.data || '').localeCompare(a.data || ''));

  emptyEl.hidden = filtered.length > 0;
  emptyEl.innerHTML = sessions.length
    ? 'Nenhuma sessão neste filtro.<br/>Tente outro treino ou mês.'
    : 'Nenhum treino registrado ainda — <a href="#/treinar" class="text-accent font-semibold">comece o primeiro</a>.';

  const exMap = new Map((store.get().exercises || []).map(e => [e.id, e]));

  listEl.innerHTML = filtered.map(s => {
    const tot = sessionTotals(s);
    const isExpanded = expandedSessionId === s.id;
    const exCount = s.entries?.length || 0;
    const metrics = [
      `${exCount} exercício${exCount === 1 ? '' : 's'}`,
      `${tot.sets} série${tot.sets === 1 ? '' : 's'}`,
    ];
    if (tot.reps > 0) metrics.push(`${tot.reps} reps`);
    if (tot.tempoSeg > 0) metrics.push(`${tot.tempoSeg}s em tempo`);

    return `
      <li class="session-item ${isExpanded ? 'is-expanded' : ''}" id="session-${s.id}">
        <button class="session-item__head" type="button" data-session-toggle="${s.id}">
          <div class="min-w-0 flex-1">
            <p class="font-medium truncate">${escapeHtml(s.workoutNome || 'Treino avulso')}</p>
            <p class="text-xs text-muted mt-0.5">${escapeHtml(formatDateFull(s.data))}</p>
            <div class="session-item__metrics">
              ${metrics.map((m, i) => i === 0 ? `<span>${m}</span>` : `<span>·</span><span>${m}</span>`).join('')}
            </div>
          </div>
          <svg class="session-item__chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
               stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>
        </button>
        ${isExpanded ? renderSessionDetail(s, exMap) : ''}
      </li>
    `;
  }).join('');
}

function renderSessionDetail(s, exMap) {
  const duration = formatDuration(s.duracaoMs);
  const rows = (s.entries || []).map(ent => {
    const ex = exMap.get(ent.exerciseId);
    const nome = ex?.nome || '(exercício removido)';
    const pills = (ent.sets || []).map((set, i) => {
      const v = 'tempoSeg' in set ? `${set.tempoSeg}s` : `${set.reps} reps`;
      return `<span class="set-pill">${i + 1} · ${v}</span>`;
    }).join('');
    return `
      <div class="session-detail__ex">
        <p class="text-sm font-medium">${escapeHtml(nome)}</p>
        <div class="set-pills">
          ${pills || '<span class="text-xs text-muted">Sem séries</span>'}
        </div>
        ${ent.notas ? `<p class="text-xs text-muted mt-1 italic">"${escapeHtml(ent.notas)}"</p>` : ''}
      </div>
    `;
  }).join('');

  return `
    <div class="session-item__detail">
      ${duration ? `<p class="text-xs text-muted mb-2">Duração: ${duration}</p>` : ''}
      ${rows || '<p class="text-xs text-muted">Nenhum exercício registrado.</p>'}
      <div class="mt-3 flex justify-end">
        <button class="btn btn-ghost text-xs" type="button" data-del-session="${s.id}">Excluir sessão</button>
      </div>
    </div>
  `;
}

/* ------------------------------------------------------------------ */
/*  Calendário                                                         */
/* ------------------------------------------------------------------ */

function renderCalendar() {
  if (!root || !calendarCursor) return;
  const { year, month } = calendarCursor;

  root.querySelector('[data-cal-title]').textContent = `${MONTHS_PT[month-1]} ${year}`;

  root.querySelector('[data-cal-head]').innerHTML =
    WEEKDAYS_PT.map(d => `<span class="cal-weekday">${d}</span>`).join('');

  const gridEl = root.querySelector('[data-cal-grid]');
  const first = new Date(year, month - 1, 1);
  const startWeekday = first.getDay();        // 0 = domingo
  const daysInMonth = new Date(year, month, 0).getDate();
  const daysTrained = uniqueDaysTrained();
  const todayKey = ymd(new Date());

  let html = '';
  for (let i = 0; i < startWeekday; i++) html += `<span class="cal-cell cal-cell--pad"></span>`;

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    const trained = daysTrained.has(key);
    const isToday = key === todayKey;
    const cls = [
      'cal-cell',
      trained ? 'has-session' : '',
      isToday ? 'is-today' : '',
    ].filter(Boolean).join(' ');
    html += `
      <button class="${cls}" type="button" data-day="${key}" ${trained ? '' : 'disabled'}>
        <span class="cal-cell__num">${d}</span>
        ${trained ? '<span class="cal-cell__dot"></span>' : ''}
      </button>
    `;
  }
  gridEl.innerHTML = html;
}

/* ------------------------------------------------------------------ */
/*  Bottom-sheet de um dia                                             */
/* ------------------------------------------------------------------ */

function openDayDetails(dayKey) {
  const sessions = sessionsForDay(dayKey);
  if (!sessions.length) return;

  sessions.sort((a, b) => (b.data || '').localeCompare(a.data || ''));

  const rows = sessions.map(s => {
    const tot = sessionTotals(s);
    const time = new Date(s.data).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const bits = [`${time}`, `${tot.sets} série${tot.sets === 1 ? '' : 's'}`];
    if (tot.reps > 0) bits.push(`${tot.reps} reps`);
    if (tot.tempoSeg > 0) bits.push(`${tot.tempoSeg}s`);
    return `
      <li class="day-session-item">
        <div class="flex items-center justify-between gap-3">
          <div class="min-w-0">
            <p class="font-medium truncate">${escapeHtml(s.workoutNome || 'Treino avulso')}</p>
            <p class="text-xs text-muted mt-0.5">${bits.join(' · ')}</p>
          </div>
          <button class="btn btn-secondary text-xs shrink-0"
                  type="button" data-open-session="${s.id}">Detalhes</button>
        </div>
      </li>
    `;
  }).join('');

  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <header class="px-4 pb-2 flex items-center justify-between">
      <div class="min-w-0">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Sessões em</p>
        <h2 class="text-lg font-semibold">${escapeHtml(formatDayTitle(dayKey))}</h2>
      </div>
      <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
    </header>
    <ul class="px-4 pb-4 space-y-2">${rows}</ul>
  `);

  ctx.el.querySelectorAll('[data-open-session]').forEach(btn => {
    btn.addEventListener('click', () => {
      expandedSessionId = btn.dataset.openSession;
      viewMode = 'list';
      ctx.close();
      updateViewVisibility();
      renderList();
      setTimeout(() => {
        const el = document.getElementById(`session-${expandedSessionId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 160);
    });
  });
}