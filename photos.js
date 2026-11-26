// photos.js
import { db, newId } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, openSheet, confirmDialog } from './ui.js';

const POSES = [
  { key: 'frontal', label: 'Frontal' },
  { key: 'lado',    label: 'De lado' },
  { key: 'costas',  label: 'De costas' },
];

const MAX_DIM = 1080;
const JPEG_QUALITY = 0.8;

let root = null;
let filterPose = '';        // '' = todas
let viewMode = 'gallery';   // 'gallery' | 'compare'

let comparePose = 'frontal';
let compareDateA = null;
let compareDateB = null;

const objectUrls = new Set();

/* ------------------------------------------------------------------ */
/*  Helpers de blob / URL                                              */
/* ------------------------------------------------------------------ */

function makeUrl(blob) {
  const url = URL.createObjectURL(blob);
  objectUrls.add(url);
  return url;
}
function clearUrls() {
  if (!objectUrls.size) return;
  const urls = Array.from(objectUrls);
  objectUrls.clear();
  setTimeout(() => { for (const u of urls) URL.revokeObjectURL(u); }, 0);
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('img load')); };
    img.src = url;
  });
}

/* ------------------------------------------------------------------ */
/*  Compressão client-side                                             */
/* ------------------------------------------------------------------ */

function compressImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('not-image'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > height && width > MAX_DIM) {
        height = Math.round(height * (MAX_DIM / width));
        width = MAX_DIM;
      } else if (height >= width && height > MAX_DIM) {
        width = Math.round(width * (MAX_DIM / height));
        height = MAX_DIM;
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('compress failed'));
      }, 'image/jpeg', JPEG_QUALITY);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('load failed')); };
    img.src = url;
  });
}

/* ------------------------------------------------------------------ */
/*  Helpers de data / labels                                           */
/* ------------------------------------------------------------------ */

const MONTHS_PT = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function formatDayLabel(day) {
  if (!day) return '';
  const [y, m, d] = day.split('-').map(Number);
  const today = todayStr();
  if (day === today) return 'Hoje';
  const now = new Date();
  const yest = new Date(now); yest.setDate(yest.getDate() - 1);
  const yKey = `${yest.getFullYear()}-${String(yest.getMonth()+1).padStart(2,'0')}-${String(yest.getDate()).padStart(2,'0')}`;
  if (day === yKey) return 'Ontem';
  if (y === now.getFullYear()) return `${d} de ${MONTHS_PT[m-1]}`;
  return `${d} ${MONTHS_PT[m-1]} ${y}`;
}
function formatDayShort(day) {
  if (!day) return '';
  const [, m, d] = day.split('-');
  return `${d}/${m}`;
}
function poseLabel(key) {
  return POSES.find(p => p.key === key)?.label || key || '—';
}
function dayOf(photo) {
  return (photo?.data || '').split('T')[0];
}

/* ------------------------------------------------------------------ */
/*  Storage                                                            */
/* ------------------------------------------------------------------ */

function formatBytes(b) {
  if (!b) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (b >= 1024 && i < units.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(b < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
}

async function updateStorageEstimate() {
  if (!root) return;
  const fill = root.querySelector('[data-storage-fill]');
  const usage = root.querySelector('[data-storage-usage]');
  const detail = root.querySelector('[data-storage-detail]');
  if (!fill || !usage || !detail) return;

  if (!navigator.storage?.estimate) {
    usage.textContent = 'Estimativa não disponível neste navegador.';
    return;
  }
  try {
    // Tenta garantir persistência (não bloqueante)
    if (navigator.storage.persist) {
      try { await navigator.storage.persist(); } catch {}
    }
    const { usage: used = 0, quota = 0 } = await navigator.storage.estimate();
    const pct = quota ? Math.min(100, (used / quota) * 100) : 0;
    fill.style.width = `${pct.toFixed(1)}%`;
    fill.classList.toggle('is-warning', pct > 80);
    detail.textContent = `${pct.toFixed(1)}%`;
    usage.textContent = `~${formatBytes(used)} de ~${formatBytes(quota)}`;
  } catch (err) {
    console.error('[photos] storage estimate', err);
    usage.textContent = 'Não foi possível estimar o uso.';
  }
}

/* ------------------------------------------------------------------ */
/*  Montagem da tela                                                   */
/* ------------------------------------------------------------------ */

export async function mountPhotos(section) {
  root = section;

  if (!section.dataset.ready) {
    section.innerHTML = `
      <header class="screen-header">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Progresso visual</p>
        <h1 class="text-2xl font-semibold tracking-tight">Fotos</h1>
        <p class="text-[11px] text-muted mt-2 flex items-center gap-1.5">
          <svg viewBox="0 0 24 24" class="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor"
               stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          Suas fotos ficam apenas neste dispositivo.
        </p>
      </header>

      <div class="px-4 space-y-4">
        <div class="grid grid-cols-2 gap-2">
          <button class="btn btn-primary" type="button" data-camera>
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor"
                 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 8.5h3l1.8-2h6.4L17 8.5h3v10.5H4z"/>
              <circle cx="12" cy="13.5" r="3.2"/>
            </svg>
            Tirar foto
          </button>
          <button class="btn btn-secondary" type="button" data-gallery>
            <svg viewBox="0 0 24 24" class="w-4 h-4" fill="none" stroke="currentColor"
                 stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3.5" y="4.5" width="17" height="15" rx="2"/>
              <path d="M3.5 15l4-4 3 3 4-4 5 5"/>
              <circle cx="9" cy="9" r="1.3"/>
            </svg>
            Galeria
          </button>
        </div>

        <input type="file" accept="image/*" capture="environment" hidden data-camera-input />
        <input type="file" accept="image/*" hidden data-gallery-input />

        <div class="card card--storage">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs text-muted">Armazenamento usado</p>
            <span class="text-xs text-muted tabular-nums" data-storage-detail>—</span>
          </div>
          <div class="storage-bar mt-2">
            <div class="storage-bar__fill" data-storage-fill style="width:0%"></div>
          </div>
          <p class="text-[10.5px] text-muted mt-1.5" data-storage-usage>Calculando…</p>
        </div>

        <div class="view-switch" data-view-switch>
          <button class="view-switch__btn is-active" data-view="gallery" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                 stroke-linecap="round" stroke-linejoin="round">
              <rect x="3.5" y="4.5" width="17" height="15" rx="2"/>
              <path d="M3.5 15l4-4 3 3 4-4 5 5"/>
            </svg>
            Galeria
          </button>
          <button class="view-switch__btn" data-view="compare" type="button">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
                 stroke-linecap="round" stroke-linejoin="round">
              <rect x="3.5" y="4.5" width="8" height="15" rx="1.5"/>
              <rect x="12.5" y="4.5" width="8" height="15" rx="1.5"/>
            </svg>
            Comparar
          </button>
        </div>

        <div data-gallery-view>
          <div class="chip-row" data-pose-filter></div>
          <div data-gallery-groups class="space-y-4 mt-3"></div>
          <p data-gallery-empty class="empty-state" hidden>
            Nenhuma foto ainda.<br/>Toque em <b>Tirar foto</b> para começar.
          </p>
        </div>

        <div data-compare-view hidden></div>
      </div>
    `;

    wireHandlers(section);
    section.dataset.ready = '1';
  }

  await store.refresh('photos');

  if (!section.dataset.subscribed) {
    store.subscribe(() => renderAll());
    section.dataset.subscribed = '1';
  }

  renderAll();
  updateStorageEstimate();
}

function wireHandlers(section) {
  // Câmera / galeria
  const cameraInput  = section.querySelector('[data-camera-input]');
  const galleryInput = section.querySelector('[data-gallery-input]');

  section.querySelector('[data-camera]').addEventListener('click', () => {
    cameraInput.value = '';
    cameraInput.click();
  });
  section.querySelector('[data-gallery]').addEventListener('click', () => {
    galleryInput.value = '';
    galleryInput.click();
  });

  const onChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) handleFile(file);
  };
  cameraInput.addEventListener('change', onChange);
  galleryInput.addEventListener('change', onChange);

  // Toggle de view
  section.querySelector('[data-view-switch]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (!btn) return;
    viewMode = btn.dataset.view;
    renderAll();
  });

  // Filtro de pose (galeria)
  section.querySelector('[data-pose-filter]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pose]');
    if (!btn) return;
    filterPose = btn.dataset.pose || '';
    renderGallery();
  });

  // Clique em miniatura
  section.querySelector('[data-gallery-groups]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-photo]');
    if (!btn) return;
    openPhotoDetail(btn.dataset.openPhoto);
  });

  // Compare view (delegação — conteúdo recriado dinamicamente)
  section.querySelector('[data-compare-view]').addEventListener('click', (e) => {
    const cpose = e.target.closest('[data-cpose]');
    if (cpose) {
      comparePose = cpose.dataset.cpose;
      compareDateA = null;
      compareDateB = null;
      renderCompare();
      return;
    }
    const shortcut = e.target.closest('[data-shortcut]');
    if (shortcut) {
      const photos = store.get().photos || [];
      const days = Array.from(new Set(
        photos.filter(p => p.pose === comparePose).map(dayOf).filter(Boolean)
      )).sort();
      if (days.length >= 2) {
        if (shortcut.dataset.shortcut === 'earliest') {
          compareDateA = days[0];
          compareDateB = days[days.length - 1];
        } else {
          compareDateA = days[days.length - 2];
          compareDateB = days[days.length - 1];
        }
        renderCompare();
      }
      return;
    }
    const dl = e.target.closest('[data-download-compare]');
    if (dl) { downloadComparison(); return; }
    const cp = e.target.closest('[data-copy-compare]');
    if (cp) { copyComparison(); return; }
  });

  // Compare view — selects e slider
  section.querySelector('[data-compare-view]').addEventListener('change', (e) => {
    const a = e.target.closest('[data-date-a]');
    const b = e.target.closest('[data-date-b]');
    if (a) { compareDateA = a.value; renderCompare(); }
    if (b) { compareDateB = b.value; renderCompare(); }
  });
  section.querySelector('[data-compare-view]').addEventListener('input', (e) => {
    const slider = e.target.closest('[data-slider]');
    if (!slider) return;
    const overlay = root.querySelector('[data-overlay]');
    const handle  = root.querySelector('[data-handle]');
    const v = Number(slider.value);
    if (overlay) overlay.style.clipPath = `inset(0 ${100 - v}% 0 0)`;
    if (handle)  handle.style.left = `${v}%`;
  });
}

/* ------------------------------------------------------------------ */
/*  Arquivo → compressão → sheet de salvar                             */
/* ------------------------------------------------------------------ */

async function handleFile(file) {
  if (!file.type.startsWith('image/')) {
    toast('Arquivo não é uma imagem', { type: 'error' });
    return;
  }
  toast('Preparando imagem…');
  let blob;
  try {
    blob = await compressImage(file);
  } catch (err) {
    console.error('[photos] compress', err);
    toast('Não foi possível processar a imagem', { type: 'error' });
    return;
  }
  const previewUrl = URL.createObjectURL(blob);
  const saved = await openSaveSheet(blob, previewUrl);
  URL.revokeObjectURL(previewUrl);
  if (saved) updateStorageEstimate();
}

function openSaveSheet(blob, previewUrl) {
  return new Promise((resolve) => {
    const today = todayStr();
    let resolved = false;
    const done = (v) => { if (!resolved) { resolved = true; resolve(v); } };

    const ctx = openSheet(`
      <div class="sheet__handle"></div>
      <header class="px-4 pb-2 flex items-center justify-between">
        <h2 class="text-lg font-semibold">Salvar foto</h2>
        <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
      </header>
      <form class="sheet__scroll px-4 pb-4 space-y-3" data-form novalidate>
        <div class="photo-preview">
          <img src="${previewUrl}" alt="Prévia" />
        </div>
        <div class="block">
          <span class="label">Pose</span>
          <div class="segmented segmented--3">
            ${POSES.map(p => `
              <label>
                <input type="radio" name="pose" value="${p.key}" ${p.key === 'frontal' ? 'checked' : ''}/>
                <span>${p.label}</span>
              </label>
            `).join('')}
          </div>
        </div>
        <label class="block">
          <span class="label">Data</span>
          <input class="input" type="date" name="data" value="${today}" max="${today}" />
        </label>
        <label class="block">
          <span class="label">Notas (opcional)</span>
          <input class="input" name="notas" type="text" placeholder="Ex.: pós-treino" />
        </label>
        <div class="flex gap-2 pt-2">
          <button type="button" class="btn btn-secondary flex-1" data-close>Cancelar</button>
          <button type="submit" class="btn btn-primary flex-1">Salvar</button>
        </div>
      </form>
    `, { onClose: () => done(false) });

    const form = ctx.el.querySelector('[data-form]');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const pose = form.elements.pose.value;
      const dateStr = form.elements.data.value;
      const notas = form.elements.notas.value.trim();
      if (!dateStr) { toast('Escolha uma data', { type: 'error' }); return; }

      let timestamp;
      if (dateStr === today) {
        timestamp = new Date().toISOString();
      } else {
        const [y, m, d] = dateStr.split('-').map(Number);
        timestamp = new Date(y, m - 1, d, 12, 0, 0).toISOString();
      }

      try {
        await db.put('photos', {
          id: newId(),
          data: timestamp,
          blob,
          pose,
          notas,
        });
        await store.refresh('photos');
        toast('Foto salva', { type: 'success' });
        ctx.close();
        done(true);
      } catch (err) {
        console.error('[photos] save', err);
        toast('Não foi possível salvar', { type: 'error' });
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/*  Render geral                                                       */
/* ------------------------------------------------------------------ */

function renderAll() {
  if (!root) return;
  clearUrls();

  const galleryView = root.querySelector('[data-gallery-view]');
  const compareView = root.querySelector('[data-compare-view]');
  if (viewMode === 'gallery') {
    galleryView.hidden = false;
    compareView.hidden = true;
    renderGallery();
  } else {
    galleryView.hidden = true;
    compareView.hidden = false;
    renderCompare();
  }

  root.querySelectorAll('[data-view]').forEach(b =>
    b.classList.toggle('is-active', b.dataset.view === viewMode)
  );
}

/* ------------------------------------------------------------------ */
/*  Galeria                                                            */
/* ------------------------------------------------------------------ */

function renderGallery() {
  if (!root) return;
  const photos = store.get().photos || [];

  const filterEl = root.querySelector('[data-pose-filter]');
  filterEl.innerHTML = [
    `<button class="chip ${!filterPose ? 'is-active' : ''}" type="button" data-pose="">Todas</button>`,
    ...POSES.map(p =>
      `<button class="chip ${filterPose === p.key ? 'is-active' : ''}" type="button" data-pose="${p.key}">${p.label}</button>`
    ),
  ].join('');

  const filtered = filterPose ? photos.filter(p => p.pose === filterPose) : photos;

  const groups = new Map();
  for (const ph of filtered) {
    const day = dayOf(ph);
    if (!day) continue;
    if (!groups.has(day)) groups.set(day, []);
    groups.get(day).push(ph);
  }
  const sortedDays = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));

  const groupsEl = root.querySelector('[data-gallery-groups]');
  const emptyEl  = root.querySelector('[data-gallery-empty]');
  emptyEl.hidden = filtered.length > 0;

  groupsEl.innerHTML = sortedDays.map(day => {
    const items = groups.get(day).sort((a, b) => (b.data || '').localeCompare(a.data || ''));
    return `
      <div class="photo-day">
        <p class="photo-day__label">${formatDayLabel(day)}</p>
        <div class="photo-thumbs">
          ${items.map(ph => `
            <button class="photo-thumb" type="button" data-open-photo="${ph.id}">
              <img src="${makeUrl(ph.blob)}" alt="${poseLabel(ph.pose)}" loading="lazy" />
              <span class="photo-thumb__pose">${poseLabel(ph.pose)}</span>
            </button>
          `).join('')}
        </div>
      </div>
    `;
  }).join('');
}

/* ------------------------------------------------------------------ */
/*  Detalhe de foto                                                    */
/* ------------------------------------------------------------------ */

function openPhotoDetail(photoId) {
  const photo = (store.get().photos || []).find(p => p.id === photoId);
  if (!photo) return;
  const url = URL.createObjectURL(photo.blob);
  const day = dayOf(photo);

  const ctx = openSheet(`
    <div class="sheet__handle"></div>
    <header class="px-4 pb-2 flex items-center justify-between">
      <div class="min-w-0">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">${poseLabel(photo.pose)}</p>
        <h2 class="text-lg font-semibold">${formatDayLabel(day)}</h2>
      </div>
      <button class="btn btn-ghost text-sm" type="button" data-close>Fechar</button>
    </header>
    <div class="sheet__scroll px-4 pb-4 space-y-3">
      <img src="${url}" alt="" class="photo-detail__img" />
      ${photo.notas ? `<p class="text-sm text-muted italic">"${escapeHtml(photo.notas)}"</p>` : ''}
      <button class="btn btn-secondary w-full" type="button" data-delete-photo>Excluir foto</button>
    </div>
  `, { onClose: () => setTimeout(() => URL.revokeObjectURL(url), 300) });

  ctx.el.querySelector('[data-delete-photo]').addEventListener('click', async () => {
    const ok = await confirmDialog('Excluir esta foto?', { confirmText: 'Excluir', danger: true });
    if (!ok) return;
    try {
      await db.del('photos', photo.id);
      await store.refresh('photos');
      toast('Foto excluída', { type: 'success' });
      ctx.close();
      updateStorageEstimate();
    } catch (err) {
      console.error('[photos] delete', err);
      toast('Não foi possível excluir', { type: 'error' });
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Comparativo                                                        */
/* ------------------------------------------------------------------ */

function availableDaysForPose(poseKey) {
  const photos = store.get().photos || [];
  return Array.from(new Set(
    photos.filter(p => p.pose === poseKey).map(dayOf).filter(Boolean)
  )).sort();
}

function pickPhotoForDay(poseKey, day) {
  const photos = store.get().photos || [];
  const list = photos
    .filter(p => p.pose === poseKey && dayOf(p) === day)
    .sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  return list[0] || null;
}

function renderCompare() {
  if (!root) return;
  const view = root.querySelector('[data-compare-view]');
  const days = availableDaysForPose(comparePose);

  if (days.length < 2) {
    view.innerHTML = `
      <div class="chip-row" data-cpose-row>
        ${POSES.map(p =>
          `<button class="chip ${comparePose === p.key ? 'is-active' : ''}" type="button" data-cpose="${p.key}">${p.label}</button>`
        ).join('')}
      </div>
      <p class="empty-state">
        ${days.length === 0
          ? `Nenhuma foto de pose <b>${poseLabel(comparePose)}</b> ainda.`
          : 'Registre fotos desta pose em pelo menos dois dias diferentes para comparar.'}
      </p>
    `;
    return;
  }

  // Ajusta seleção se inválida
  if (!compareDateA || !days.includes(compareDateA)) compareDateA = days[0];
  if (!compareDateB || !days.includes(compareDateB)) compareDateB = days[days.length - 1];
  if (compareDateA === compareDateB && days.length >= 2) {
    // Garante pelo menos duas datas distintas
    if (compareDateA === days[0]) compareDateB = days[days.length - 1];
    else compareDateA = days[0];
  }

  const photoA = pickPhotoForDay(comparePose, compareDateA);
  const photoB = pickPhotoForDay(comparePose, compareDateB);

  const optionsHtml = days.map(d =>
    `<option value="${d}">${formatDayLabel(d)}</option>`
  ).join('');

  const urlA = photoA ? makeUrl(photoA.blob) : '';
  const urlB = photoB ? makeUrl(photoB.blob) : '';

  view.innerHTML = `
    <div class="chip-row" data-cpose-row>
      ${POSES.map(p =>
        `<button class="chip ${comparePose === p.key ? 'is-active' : ''}" type="button" data-cpose="${p.key}">${p.label}</button>`
      ).join('')}
    </div>

    <div class="compare-controls">
      <label class="compare-controls__field">
        <span class="label">Data A</span>
        <select class="input" data-date-a>${optionsHtml}</select>
      </label>
      <label class="compare-controls__field">
        <span class="label">Data B</span>
        <select class="input" data-date-b>${optionsHtml}</select>
      </label>
    </div>

    <div class="chip-row mt-2">
      <button class="chip" type="button" data-shortcut="earliest">Mais antiga ↔ mais recente</button>
      <button class="chip" type="button" data-shortcut="latest">Últimas duas</button>
    </div>

    <div class="compare-view mt-3">
      <img class="compare-img" src="${urlB}" alt="" />
      <img class="compare-img compare-img--overlay" src="${urlA}" alt=""
           data-overlay style="clip-path: inset(0 50% 0 0);" />
      <div class="compare-handle" data-handle style="left:50%"></div>
      <input type="range" class="compare-slider" min="0" max="100" value="50" data-slider
             aria-label="Comparar antes e depois" />
      <span class="compare-label compare-label--a">${formatDayShort(compareDateA)}</span>
      <span class="compare-label compare-label--b">${formatDayShort(compareDateB)}</span>
    </div>

    <div class="flex gap-2 mt-3">
      <button class="btn btn-secondary flex-1" type="button" data-download-compare>Baixar</button>
      <button class="btn btn-secondary flex-1" type="button" data-copy-compare>Copiar</button>
    </div>
  `;

  // Sincroniza valores dos selects
  const selA = view.querySelector('[data-date-a]');
  const selB = view.querySelector('[data-date-b]');
  if (selA) selA.value = compareDateA;
  if (selB) selB.value = compareDateB;
}

/* ------------------------------------------------------------------ */
/*  Canvas do comparativo                                              */
/* ------------------------------------------------------------------ */

async function buildComparisonCanvas() {
  const photoA = pickPhotoForDay(comparePose, compareDateA);
  const photoB = pickPhotoForDay(comparePose, compareDateB);
  if (!photoA || !photoB) return null;

  const [imgA, imgB] = await Promise.all([
    loadImageFromBlob(photoA.blob),
    loadImageFromBlob(photoB.blob),
  ]);

  const pad = 16;
  const gap = 12;
  const labelH = 44;
  const maxH = 800;

  const targetH = Math.min(maxH, Math.max(imgA.height, imgB.height));
  const scaleA = targetH / imgA.height;
  const scaleB = targetH / imgB.height;
  const wA = Math.round(imgA.width * scaleA);
  const wB = Math.round(imgB.width * scaleB);

  const totalW = pad * 2 + wA + gap + wB;
  const totalH = pad * 2 + targetH + labelH;

  const canvas = document.createElement('canvas');
  canvas.width = totalW;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#0b0f14';
  ctx.fillRect(0, 0, totalW, totalH);

  ctx.drawImage(imgA, pad, pad, wA, targetH);
  ctx.drawImage(imgB, pad + wA + gap, pad, wB, targetH);

  ctx.fillStyle = '#e8edf4';
  ctx.font = 'bold 16px -apple-system, system-ui, "Segoe UI", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const labelY = pad + targetH + labelH / 2;

  ctx.fillText(formatDayLabel(compareDateA), pad + wA / 2, labelY);
  ctx.fillText(formatDayLabel(compareDateB), pad + wA + gap + wB / 2, labelY);

  // Marca "A" e "B" em círculos discretos nos cantos
  ctx.fillStyle = 'rgba(163,230,53,.85)';
  ctx.beginPath();
  ctx.arc(pad + 16, pad + 16, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(pad + wA + gap + 16, pad + 16, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0b0f14';
  ctx.font = 'bold 13px -apple-system, system-ui, "Segoe UI", sans-serif';
  ctx.fillText('A', pad + 16, pad + 17);
  ctx.fillText('B', pad + wA + gap + 16, pad + 17);

  return canvas;
}

async function downloadComparison() {
  try {
    const canvas = await buildComparisonCanvas();
    if (!canvas) { toast('Selecione duas datas com fotos', { type: 'error' }); return; }
    canvas.toBlob((blob) => {
      if (!blob) { toast('Falha ao gerar imagem', { type: 'error' }); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `comparativo-${comparePose}-${compareDateA}-${compareDateB}.jpg`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Download iniciado', { type: 'success' });
    }, 'image/jpeg', 0.9);
  } catch (err) {
    console.error('[photos] download compare', err);
    toast('Não foi possível gerar o comparativo', { type: 'error' });
  }
}

async function copyComparison() {
  try {
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      toast('Copiar não suportado — baixe a imagem', { type: 'error' });
      return;
    }
    const canvas = await buildComparisonCanvas();
    if (!canvas) { toast('Selecione duas datas com fotos', { type: 'error' }); return; }
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    if (!blob) { toast('Falha ao gerar imagem', { type: 'error' }); return; }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    toast('Comparativo copiado', { type: 'success' });
  } catch (err) {
    console.error('[photos] copy compare', err);
    toast('Não foi possível copiar — use Baixar', { type: 'error' });
  }
}