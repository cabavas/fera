// router.js
import { mountExercises } from './exercises.js';
import { mountTreinar, mountBuilder } from './workouts.js';
import { mountSession, promptResumeIfAny } from './sessions.js';
import { mountHistory } from './history.js';
import { mountBody } from './body.js';
import { mountPhotos } from './photos.js';
import { mountSettings, initTheme } from './settings.js';
import { toast } from './toast.js';
import { seedExercisesIfNeeded } from './seed.js';
import { mountNivel, precisaDoTeste } from './nivel.js';

const mounters = {
  treinar: mountTreinar,
  exercicios: mountExercises,
  treino: mountBuilder,
  sessao: mountSession,
  historico: mountHistory,
  corpo: mountBody,
  fotos: mountPhotos,
  ajustes: mountSettings,
  nivel: mountNivel,
};

const mounted = new Set();

function parseHash() {
  const raw = (location.hash || '#/treinar').replace(/^#/, '');
  const parts = raw.split('/').filter(Boolean);
  return { base: '/' + (parts[0] || 'treinar'), param: parts[1] || null };
}
function screenNameFor(base) {
  const key = base.replace(/^\//, '');
  return mounters[key] ? key : 'treinar';
}

function apply() {
  const { base, param } = parseHash();
  const name = screenNameFor(base);

  document.querySelectorAll('[data-screen]').forEach(s => {
    s.hidden = s.dataset.screen !== name;
  });

  if (!mounted.has(name)) {
    mounters[name](document.querySelector(`[data-screen="${name}"]`), { param });
    mounted.add(name);
  } else if (name === 'treino' || name === 'sessao') {
    mounters[name](document.querySelector(`[data-screen="${name}"]`), { param });
  } else if (['fotos', 'corpo', 'historico', 'ajustes', 'nivel'].includes(name)) {
    mounters[name](document.querySelector(`[data-screen="${name}"]`), { param });
  }

  if (name !== 'nivel') document.body.classList.remove('is-onboarding');

  const tabKey = (name === 'treino' || name === 'sessao' || name === 'exercicios' || name === 'nivel') ? 'treinar' : name;
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.tab === tabKey;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });

  window.scrollTo({ top: 0 });
}

/* ------------------------------------------------------------------ */
/*  Tratamento global de erros                                         */
/* ------------------------------------------------------------------ */

let lastErrorToast = 0;
function reportError(err) {
  console.error('[app]', err);
  const now = Date.now();
  if (now - lastErrorToast < 1500) return; // evita rajadas de toasts
  lastErrorToast = now;
  const msg = err?.userMessage || (err?.isDbError ? 'Erro ao acessar os dados.' : 'Algo deu errado. Tente novamente.');
  toast(msg, { type: 'error', timeout: 3500 });
}
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));
window.addEventListener('error', (e) => {
  // Ignora falhas de carregamento de recursos (img/script), que não têm e.error
  if (e.error) reportError(e.error);
});

/* ------------------------------------------------------------------ */
/*  Offline + Service Worker                                           */
/* ------------------------------------------------------------------ */

function updateOnlineBanner() {
  let el = document.getElementById('offline-banner');
  if (navigator.onLine) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'offline-banner';
    el.className = 'offline-banner';
    el.textContent = 'Você está offline — tudo continua funcionando e salvo no dispositivo.';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }
}
window.addEventListener('offline', updateOnlineBanner);
window.addEventListener('online', () => {
  document.getElementById('offline-banner')?.remove();
});

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;

  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./service-worker.js', { updateViaCache: 'none' }).then((reg) => {
    // Checa atualização ao voltar para o app
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(err => console.warn('[sw] registro falhou', err));

  // Nova versão assumiu o controle: recarrega para aplicar na hora,
  // exceto durante um treino (aí só avisa, para não interromper).
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    if (location.hash.startsWith('#/sessao')) {
      toast('Nova versão instalada. Ela será aplicada quando você reabrir o app.', { timeout: 4500 });
      return;
    }
    reloading = true;
    location.reload();
  });
}

window.addEventListener('hashchange', apply);
window.addEventListener('DOMContentLoaded', async () => {
  if (!location.hash) history.replaceState(null, '', '#/treinar');
  initTheme();
  try { await seedExercisesIfNeeded(); }
  catch (err) { console.error('[seed]', err); }
  // Primeiro acesso: abre o teste de nível (exceto se houver sessão em andamento para retomar)
  let primeiroAcesso = false;
  try { primeiroAcesso = await precisaDoTeste(); } catch {}
  if (primeiroAcesso && !location.hash.startsWith('#/sessao')) {
    history.replaceState(null, '', '#/nivel');
  }
  apply();
  registerServiceWorker();
  if (!navigator.onLine) updateOnlineBanner();
  try { await promptResumeIfAny(); } catch (err) { reportError(err); }
});