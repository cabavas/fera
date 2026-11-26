// router.js
import { mountExercises } from './exercises.js';
import { mountTreinar, mountBuilder } from './workouts.js';
import { mountSession, promptResumeIfAny } from './sessions.js';
import { mountHistory } from './history.js';
import { mountBody } from './body.js';
import { mountPhotos } from './photos.js';

const mounters = {
  treinar: mountTreinar,
  exercicios: mountExercises,
  treino: mountBuilder,
  sessao: mountSession,
  historico: mountHistory,
  corpo: mountBody,
  fotos: mountPhotos,
  ajustes: () => {},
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
  } else if (name === 'fotos' || name === 'corpo' || name === 'historico') {
    mounters[name](document.querySelector(`[data-screen="${name}"]`), { param });
  }

  const tabKey = (name === 'treino' || name === 'sessao' || name === 'exercicios') ? 'treinar' : name;
  document.querySelectorAll('.tab').forEach(t => {
    const on = t.dataset.tab === tabKey;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });

  window.scrollTo({ top: 0 });
}

window.addEventListener('hashchange', apply);
window.addEventListener('DOMContentLoaded', async () => {
  if (!location.hash) history.replaceState(null, '', '#/treinar');
  apply();
  await promptResumeIfAny();
});