// store.js
import { db } from './db.js';

const state = {
  exercises: [],
  workouts: [],
  sessions: [],
  bodyMetrics: [],
  photos: [],
  settings: {},
  hydrated: false,
};

const subs = new Set();

function emit() {
  for (const fn of subs) {
    try { fn(state); } catch (e) { console.error('[store]', e); }
  }
}

export const store = {
  get: () => state,
  subscribe(fn) {
    subs.add(fn);
    return () => subs.delete(fn);
  },
  set(patch) { Object.assign(state, patch); emit(); },
  async refresh(name) {
    if (name === 'exercises') {
      const list = await db.getAll('exercises');
      list.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
      state.exercises = list;
    } else if (name === 'workouts') {
      const list = await db.getAll('workouts');
      list.sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || ''));
      state.workouts = list;
    } else if (name === 'sessions') {
      state.sessions = await db.getAll('sessions');
    } else if (name === 'bodyMetrics') {
      state.bodyMetrics = await db.getAll('bodyMetrics');
    } else if (name === 'photos') {
      state.photos = await db.getAll('photos');
    } else if (name === 'settings') {
      const rows = await db.getAll('settings');
      state.settings = Object.fromEntries(rows.map(r => [r.key, r.value]));
    }
    emit();
  },
  async refreshAll() {
    await Promise.all(
      ['exercises', 'workouts', 'sessions', 'bodyMetrics', 'photos', 'settings'].map(n => store.refresh(n))
    );
    state.hydrated = true;
    emit();
  },
};