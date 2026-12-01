// settings.js — tela Ajustes: tema, backup (export/import), instalação, armazenamento e zona de perigo
import { db, STORES } from './db.js';
import { store } from './store.js';
import { toast } from './toast.js';
import { escapeHtml, openSheet, confirmDialog } from './ui.js';
import { REST_OPCOES, getRestSeconds, setRestSeconds, formatRest } from './rest-timer.js';

export const APP_VERSION = '1.9.4';
const EXPORT_FORMAT = 'fera-backup';
const EXPORT_FORMAT_VERSION = 1;
const THEME_KEY = 'theme';
const THEME_LS = 'fera-theme';

let root = null;

/* ------------------------------------------------------------------ */
/*  Instalação (beforeinstallprompt)                                   */
/* ------------------------------------------------------------------ */

let deferredInstall = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  renderInstall();
});
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
  toast('App instalado!', { type: 'success' });
  renderInstall();
});

function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}
function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/* ------------------------------------------------------------------ */
/*  Tema                                                               */
/* ------------------------------------------------------------------ */

export function applyTheme(theme) {
  const light = theme === 'light';
  if (light) document.documentElement.dataset.theme = 'light';
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', light ? '#f4f6f9' : '#0b0f14');
  try { localStorage.setItem(THEME_LS, light ? 'light' : 'dark'); } catch {}
}

function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

async function setTheme(theme) {
  applyTheme(theme);
  try { await db.put('settings', { key: THEME_KEY, value: theme }); }
  catch (err) { toast(err.userMessage || 'Não foi possível salvar o tema.', { type: 'error' }); }
}

/** Sincroniza o tema salvo no IndexedDB (fonte da verdade) com o localStorage (boot rápido). */
export async function initTheme() {
  try {
    const row = await db.getById('settings', THEME_KEY);
    if (row?.value) applyTheme(row.value);
  } catch { /* tema é cosmético; ignora */ }
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function dataUrlToBlob(dataUrl) {
  const res = await fetch(dataUrl);
  return res.blob();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayStamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/* ------------------------------------------------------------------ */
/*  Exportar                                                           */
/* ------------------------------------------------------------------ */

async function exportData(includePhotos) {
  const data = await db.dumpAll();

  if (includePhotos) {
    data.photos = await Promise.all(data.photos.map(async (p) => {
      const { blob, ...rest } = p;
      return { ...rest, blobDataUrl: blob ? await blobToDataUrl(blob) : null };
    }));
  } else {
    data.photos = [];
  }

  const payload = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    appVersion: APP_VERSION,
    exportedAt: new Date().toISOString(),
    includesPhotos: !!includePhotos,
    data,
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  downloadBlob(blob, `fera-backup-${todayStamp()}${includePhotos ? '-com-fotos' : ''}.json`);
  return blob.size;
}

async function openExportSheet() {
  const photos = await db.getAll('photos');
  const photoBytes = photos.reduce((acc, p) => acc + (p.blob?.size || 0), 0);
  // base64 aumenta ~33%
  const estimated = Math.round(photoBytes * 1.37);

  const sheet = openSheet(`
    <div class="sheet__handle"></div>
    <div class="p-4 space-y-4">
      <div>
        <h2 class="text-lg font-semibold">Exportar dados</h2>
        <p class="text-sm text-muted mt-1">Gera um arquivo .json com treinos, sessões, medidas e ajustes.</p>
      </div>

      <label class="flex items-start gap-3 card cursor-pointer">
        <input type="checkbox" class="mt-1" style="accent-color: rgb(var(--c-accent))" data-include-photos ${photos.length ? '' : 'disabled'} />
        <span class="min-w-0">
          <span class="block font-medium">Incluir fotos</span>
          <span class="block text-xs text-muted mt-0.5">
            ${photos.length
              ? `${photos.length} foto(s) · aumenta o arquivo em ~${formatBytes(estimated)}`
              : 'Nenhuma foto salva.'}
          </span>
        </span>
      </label>
      <p class="note-hidden" data-size-warning hidden>
        Arquivo grande: o download pode demorar e alguns celulares limitam o tamanho de arquivos compartilhados.
      </p>

      <div class="grid grid-cols-2 gap-2">
        <button class="btn btn-secondary" type="button" data-close>Cancelar</button>
        <button class="btn btn-primary" type="button" data-go>Exportar</button>
      </div>
    </div>
  `);

  const cb = sheet.el.querySelector('[data-include-photos]');
  const warn = sheet.el.querySelector('[data-size-warning]');
  cb.addEventListener('change', () => { warn.hidden = !(cb.checked && estimated > 20 * 1024 * 1024); });

  sheet.el.querySelector('[data-go]').addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Gerando…';
    try {
      const size = await exportData(cb.checked);
      toast(`Backup exportado (${formatBytes(size)})`, { type: 'success' });
      sheet.close();
    } catch (err) {
      console.error('[settings] export', err);
      toast(err.userMessage || 'Falha ao exportar os dados.', { type: 'error' });
      btn.disabled = false;
      btn.textContent = 'Exportar';
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Importar                                                           */
/* ------------------------------------------------------------------ */

function isPlainObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }

/** Valida e normaliza o JSON de backup. Lança Error com mensagem amigável. */
async function parseBackup(text) {
  let json;
  try { json = JSON.parse(text); }
  catch { throw new Error('Arquivo não é um JSON válido.'); }

  if (!isPlainObject(json) || json.format !== EXPORT_FORMAT || !isPlainObject(json.data)) {
    throw new Error('Este arquivo não é um backup do app.');
  }
  if (Number(json.formatVersion) > EXPORT_FORMAT_VERSION) {
    throw new Error('Backup criado por uma versão mais nova do app. Atualize antes de importar.');
  }

  const data = {};
  for (const name of STORES) {
    const rows = json.data[name] ?? [];
    if (!Array.isArray(rows)) throw new Error(`Seção "${name}" inválida no backup.`);
    for (const r of rows) {
      if (!isPlainObject(r)) throw new Error(`Registro inválido em "${name}".`);
      if (name === 'settings' ? typeof r.key !== 'string' : (r.id == null || r.id === '')) {
        throw new Error(`Registro sem identificador em "${name}".`);
      }
    }
    data[name] = rows;
  }

  // Exercícios: garante nomeLower (índice único) e detecta duplicados
  const seen = new Set();
  for (const ex of data.exercises) {
    if (typeof ex.nome !== 'string' || !ex.nome.trim()) throw new Error('Exercício sem nome no backup.');
    ex.nomeLower = ex.nome.trim().toLowerCase();
    if (seen.has(ex.nomeLower)) throw new Error(`Exercício duplicado no backup: "${ex.nome}".`);
    seen.add(ex.nomeLower);
  }
  for (const s of data.sessions) {
    if (!Array.isArray(s.entries)) throw new Error('Sessão com formato inválido no backup.');
  }
  for (const w of data.workouts) {
    if (w.exerciseIds != null && !Array.isArray(w.exerciseIds)) {
      throw new Error('Treino com formato inválido no backup.');
    }
  }

  // Fotos: reconverte base64 → Blob; descarta as sem imagem
  const photos = [];
  for (const p of data.photos) {
    const { blobDataUrl, ...rest } = p;
    if (typeof blobDataUrl === 'string' && blobDataUrl.startsWith('data:image/')) {
      photos.push({ ...rest, blob: await dataUrlToBlob(blobDataUrl) });
    }
  }
  data.photos = photos;

  return { meta: json, data };
}

function countsLine(data) {
  const c = n => (data[n] || []).length;
  return `${c('exercises')} exercícios · ${c('workouts')} treinos · ${c('sessions')} sessões · ` +
         `${c('bodyMetrics')} registros corporais · ${c('photos')} fotos`;
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => resolve(input.files?.[0] || null), { once: true });
    input.click();
  });
}

async function importFlow() {
  const file = await pickFile('application/json,.json');
  if (!file) return;

  let parsed;
  try {
    parsed = await parseBackup(await file.text());
  } catch (err) {
    toast(err.message || 'Backup inválido.', { type: 'error', timeout: 4000 });
    return;
  }

  const { meta, data } = parsed;
  const when = meta.exportedAt ? new Date(meta.exportedAt).toLocaleString('pt-BR') : 'data desconhecida';
  const keepPhotos = !meta.includesPhotos;

  const ok = await confirmDialog(
    `Backup de ${when}: ${countsLine(data)}.\n\n` +
    `Isso SUBSTITUI todos os dados atuais` +
    (keepPhotos ? ' (suas fotos atuais serão mantidas, pois o backup não contém fotos).' : ', incluindo as fotos.') +
    ' Continuar?',
    { confirmText: 'Substituir', danger: true }
  );
  if (!ok) return;

  try {
    if (keepPhotos) data.photos = await db.getAll('photos');
    await db.replaceAll(data);
    toast('Dados importados com sucesso.', { type: 'success' });
    // Recarrega para zerar estados em memória (sessão ativa, filtros, caches de telas)
    setTimeout(() => { location.hash = '#/treinar'; location.reload(); }, 700);
  } catch (err) {
    console.error('[settings] import', err);
    toast(err.userMessage || 'Falha ao importar. Nenhum dado foi alterado.', { type: 'error', timeout: 4000 });
  }
}

/* ------------------------------------------------------------------ */
/*  Zona de perigo                                                     */
/* ------------------------------------------------------------------ */

async function wipeFlow() {
  const first = await confirmDialog(
    'Apagar TODOS os dados (exercícios, treinos, histórico, medidas e fotos)? Essa ação não pode ser desfeita.',
    { confirmText: 'Continuar', danger: true }
  );
  if (!first) return;

  const sheet = openSheet(`
    <div class="sheet__handle"></div>
    <form class="p-4 space-y-4" data-form>
      <div>
        <h2 class="text-lg font-semibold text-red-400">Confirmação final</h2>
        <p class="text-sm text-muted mt-1">
          Digite <strong class="text-ink">APAGAR</strong> para confirmar. Considere exportar um backup antes.
        </p>
      </div>
      <input class="input" type="text" autocomplete="off" autocapitalize="characters"
             spellcheck="false" placeholder="APAGAR" data-confirm-input />
      <div class="grid grid-cols-2 gap-2">
        <button class="btn btn-secondary" type="button" data-close>Cancelar</button>
        <button class="btn btn-danger" type="submit" data-go disabled>Apagar tudo</button>
      </div>
    </form>
  `);

  const input = sheet.el.querySelector('[data-confirm-input]');
  const go = sheet.el.querySelector('[data-go]');
  input.addEventListener('input', () => { go.disabled = input.value.trim() !== 'APAGAR'; });
  setTimeout(() => input.focus(), 250);

  sheet.el.querySelector('[data-form]').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (input.value.trim() !== 'APAGAR') return;
    go.disabled = true;
    try {
      await db.clearAll();
      try { localStorage.removeItem(THEME_LS); } catch {}
      sheet.close();
      toast('Todos os dados foram apagados.', { type: 'success' });
      setTimeout(() => { location.hash = '#/treinar'; location.reload(); }, 700);
    } catch (err) {
      console.error('[settings] wipe', err);
      toast(err.userMessage || 'Falha ao apagar os dados.', { type: 'error' });
      go.disabled = false;
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Render                                                             */
/* ------------------------------------------------------------------ */

function renderInstall() {
  const slot = root?.querySelector('[data-install]');
  if (!slot) return;
  let desc, action = '';
  if (isStandalone()) {
    desc = 'O app já está instalado neste dispositivo.';
    action = '<span class="chip chip--static">Instalado</span>';
  } else if (deferredInstall) {
    desc = 'Adicione à tela inicial para usar offline em tela cheia.';
    action = '<button class="btn btn-primary text-sm shrink-0" type="button" data-action="install">Instalar</button>';
  } else if (isIOS()) {
    desc = 'No Safari, toque em Compartilhar → “Adicionar à Tela de Início”.';
  } else {
    desc = 'Use o menu do navegador → “Instalar app” / “Adicionar à tela inicial”.';
  }
  slot.innerHTML = `
    <div class="min-w-0">
      <p class="font-medium">Instalar app</p>
      <p class="text-xs text-muted">${escapeHtml(desc)}</p>
    </div>
    ${action}
  `;
}

async function renderStorage() {
  const el = root?.querySelector('[data-storage]');
  if (!el) return;
  try {
    const counts = await Promise.all(
      ['exercises', 'workouts', 'sessions', 'bodyMetrics', 'photos'].map(n => db.count(n))
    );
    const [ex, wo, se, bm, ph] = counts;
    let usage = '';
    if (navigator.storage?.estimate) {
      const { usage: used = 0, quota = 0 } = await navigator.storage.estimate();
      usage = `~${formatBytes(used)} usados${quota ? ` de ~${formatBytes(quota)}` : ''}`;
    } else {
      usage = 'Estimativa de uso indisponível neste navegador';
    }
    el.innerHTML = `
      <p class="text-xs text-muted">${escapeHtml(usage)}</p>
      <p class="text-xs text-muted mt-0.5">${ex} exercícios · ${wo} treinos · ${se} sessões · ${bm} registros corporais · ${ph} fotos</p>
    `;
  } catch (err) {
    el.innerHTML = `<p class="text-xs text-red-400">${escapeHtml(err.userMessage || 'Erro ao ler o armazenamento.')}</p>`;
  }
}

function renderTheme() {
  const t = currentTheme();
  root.querySelectorAll('[name="theme"]').forEach(r => { r.checked = r.value === t; });
}

export function mountSettings(section) {
  root = section;

  if (!section.dataset.ready) {
    section.dataset.ready = '1';
    section.innerHTML = `
      <header class="screen-header">
        <p class="text-[11px] uppercase tracking-[0.18em] text-muted">Configurações</p>
        <h1 class="text-2xl font-semibold tracking-tight">Ajustes</h1>
      </header>

      <div class="px-4 space-y-4">
        <div>
          <div class="section-title"><h2>Geral</h2></div>
          <ul class="card card--list divide-y divide-line">
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Tema</p>
                <p class="text-xs text-muted">Escuro é o padrão</p>
              </div>
              <div class="segmented segmented--compact w-40 shrink-0">
                <label><input type="radio" name="theme" value="dark" /><span>Escuro</span></label>
                <label><input type="radio" name="theme" value="light" /><span>Claro</span></label>
              </div>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Descanso entre séries</p>
                <p class="text-xs text-muted">Contagem regressiva ao concluir cada série</p>
              </div>
              <select class="input input--sm w-24 shrink-0" data-rest-select>
                ${REST_OPCOES.map(s => `<option value="${s}">${formatRest(s)}</option>`).join('')}
              </select>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Teste de nível</p>
                <p class="text-xs text-muted">Refazer o teste e recalcular o treino padrão</p>
              </div>
              <a href="#/nivel" class="btn btn-secondary text-sm shrink-0">Refazer</a>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Biblioteca de exercícios</p>
                <p class="text-xs text-muted">Cadastrar, editar e remover</p>
              </div>
              <a href="#/exercicios" class="btn btn-secondary text-sm shrink-0">Abrir</a>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Unidades</p>
                <p class="text-xs text-muted">Sistema métrico (kg / cm)</p>
              </div>
              <span class="chip chip--static">kg · cm</span>
            </li>
            <li class="list-row" data-install></li>
          </ul>
        </div>

        <div>
          <div class="section-title"><h2>Backup</h2></div>
          <ul class="card card--list divide-y divide-line">
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Exportar dados</p>
                <p class="text-xs text-muted">Baixar backup em JSON</p>
              </div>
              <button class="btn btn-secondary text-sm shrink-0" type="button" data-action="export">Exportar</button>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Importar dados</p>
                <p class="text-xs text-muted">Restaurar de um backup (substitui os dados atuais)</p>
              </div>
              <button class="btn btn-secondary text-sm shrink-0" type="button" data-action="import">Importar</button>
            </li>
          </ul>
        </div>

        <div>
          <div class="section-title"><h2>Sobre</h2></div>
          <ul class="card card--list divide-y divide-line">
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Armazenamento local</p>
                <div data-storage><p class="text-xs text-muted">Verificando…</p></div>
              </div>
            </li>
            <li class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Versão</p>
                <p class="text-xs text-muted">${APP_VERSION}${navigator.onLine ? '' : ' · offline'}</p>
              </div>
            </li>
          </ul>
        </div>

        <div>
          <div class="section-title"><h2 class="!text-red-400">Zona de perigo</h2></div>
          <div class="card danger-zone">
            <div class="list-row">
              <div class="min-w-0 flex-1">
                <p class="font-medium">Apagar todos os dados</p>
                <p class="text-xs text-muted">Remove exercícios, treinos, histórico, medidas e fotos deste dispositivo.</p>
              </div>
              <button class="btn btn-danger text-sm shrink-0" type="button" data-action="wipe">Apagar</button>
            </div>
          </div>
        </div>

        <p class="text-center text-[11px] text-muted/70 pb-2">
          Seus dados ficam apenas neste dispositivo. Faça backups periódicos.
        </p>
      </div>
    `;

    section.addEventListener('change', async (e) => {
      if (e.target.name === 'theme') setTheme(e.target.value);
      if (e.target.matches('[data-rest-select]')) {
        try {
          await setRestSeconds(Number(e.target.value));
          toast(`Descanso padrão: ${formatRest(Number(e.target.value))}`, { type: 'success' });
        } catch (err) {
          toast(err.userMessage || 'Não foi possível salvar.', { type: 'error' });
        }
      }
    });

    section.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'export') openExportSheet();
      else if (action === 'import') importFlow();
      else if (action === 'wipe') wipeFlow();
      else if (action === 'install' && deferredInstall) {
        const ev = deferredInstall;
        deferredInstall = null;
        ev.prompt();
        try {
          const { outcome } = await ev.userChoice;
          if (outcome !== 'accepted') toast('Instalação cancelada.');
        } catch {}
        renderInstall();
      }
    });

    store.subscribe(() => { if (!section.hidden) renderStorage(); });
  }

  renderTheme();
  getRestSeconds().then(sec => {
    const sel = section.querySelector('[data-rest-select]');
    if (!sel) return;
    if (!REST_OPCOES.includes(sec)) sel.insertAdjacentHTML('beforeend', `<option value="${sec}">${formatRest(sec)}</option>`);
    sel.value = String(sec);
  });
  renderInstall();
  renderStorage();
}
