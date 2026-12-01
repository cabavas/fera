// program.js — programa automático: teste de nível → passos por família → treino padrão → progressão
import { db, newId } from './db.js';
import { store } from './store.js';
import { ESCADAS, ESCADA_POR_KEY, exerciseRecordFor, SERIES_ALVO } from './seed.js';

const PROGRAM_KEY = 'program';
const LOG_MAX = 100;
export const PROGRAM_WORKOUT_NAME = 'Meu treino';

/*
  Estrutura salva em settings['program']:
  {
    version: 1,
    criadoEm, atualizadoEm,
    temBarra: boolean,
    teste: { flexoes, barras, agachamentos } | null,   // respostas do teste (null = pulou)
    passos: { push: 4, pull: 2, squat: 3, row: 4, dip: 1 },
    workoutId: string,
    log: [{ data, familia, de, para, motivo: 'teste'|'auto'|'facil'|'dificil'|'manual' }]
  }
*/

/* ------------------------------------------------------------------ */
/*  Teste de nível: respostas → passo inicial em cada escada           */
/* ------------------------------------------------------------------ */

export const OPCOES_TESTE = {
  flexoes: [
    { v: '0',     label: 'Nenhuma' },
    { v: '1-5',   label: '1 a 5' },
    { v: '6-15',  label: '6 a 15' },
    { v: '16-30', label: '16 a 30' },
    { v: '31+',   label: 'Mais de 30' },
  ],
  barras: [
    { v: 'nohang', label: 'Nenhuma — não aguento 30s pendurado' },
    { v: 'hang',   label: 'Nenhuma — mas aguento 30s pendurado' },
    { v: '1-3',    label: '1 a 3' },
    { v: '4-8',    label: '4 a 8' },
    { v: '9-15',   label: '9 a 15' },
    { v: '16+',    label: 'Mais de 15' },
  ],
  agachamentos: [
    { v: '<10',   label: 'Menos de 10' },
    { v: '10-24', label: '10 a 24' },
    { v: '25-49', label: '25 a 49' },
    { v: '50+',   label: '50 ou mais' },
  ],
};

const MAPA = {
  push:  { '0': 1, '1-5': 2, '6-15': 4, '16-30': 6, '31+': 9 },
  dip:   { '0': 0, '1-5': 0, '6-15': 1, '16-30': 3, '31+': 6 },          // derivado das flexões
  pull:  { nohang: 0, hang: 1, '1-3': 2, '4-8': 4, '9-15': 8, '16+': 9 },
  row:   { nohang: 0, hang: 1, '1-3': 2, '4-8': 4, '9-15': 6, '16+': 8 }, // derivado das barras
  squat: { '<10': 0, '10-24': 3, '25-49': 5, '50+': 7 },
};

export function passosFromTeste({ temBarra, flexoes, barras, agachamentos }) {
  const passos = {
    push:  MAPA.push[flexoes] ?? 0,
    dip:   MAPA.dip[flexoes] ?? 0,
    squat: MAPA.squat[agachamentos] ?? 0,
  };
  if (temBarra) {
    passos.pull = MAPA.pull[barras] ?? 0;
    passos.row  = MAPA.row[barras] ?? 0;
  } else {
    // Sem barra: remada só nas variações de mesa/cadeira
    passos.row = (flexoes === '0' || flexoes === '1-5') ? 0 : 1;
  }
  return passos;
}

/* ------------------------------------------------------------------ */
/*  Helpers de escada                                                  */
/* ------------------------------------------------------------------ */

export function familiasAtivas(p) {
  return ESCADAS.filter(e => e.key !== 'pull' || p.temBarra);
}

/** Maior passo permitido com o equipamento disponível. */
export function passoMaximo(escada, temBarra) {
  if (temBarra) return escada.passos.length - 1;
  let i = -1;
  while (i + 1 < escada.passos.length && !escada.passos[i + 1].barra) i++;
  return Math.max(0, i);
}

function clampPasso(escada, temBarra, i) {
  return Math.min(Math.max(0, i), passoMaximo(escada, temBarra));
}

export function passoAtual(p, key) {
  const escada = ESCADA_POR_KEY[key];
  return escada.passos[clampPasso(escada, p.temBarra, p.passos[key] ?? 0)];
}

/** Descrição legível da meta: "3 × 8–15 reps" */
export function metaTexto(passo) {
  const [min, max] = passo.faixa;
  return `${SERIES_ALVO} × ${min}–${max} ${passo.tipo === 'tempo' ? 's' : 'reps'}`;
}

/* ------------------------------------------------------------------ */
/*  Persistência                                                       */
/* ------------------------------------------------------------------ */

export async function getProgram() {
  const row = await db.getById('settings', PROGRAM_KEY);
  return row?.value || null;
}

async function saveProgram(p) {
  p.atualizadoEm = new Date().toISOString();
  if (p.log.length > LOG_MAX) p.log = p.log.slice(-LOG_MAX);
  await db.put('settings', { key: PROGRAM_KEY, value: p });
  await store.refresh('settings');
}

/** Garante que o exercício do passo exista na biblioteca (o usuário pode tê-lo excluído). */
async function ensureExercise(escada, passo) {
  let list = store.get().exercises;
  if (!list.length) { await store.refresh('exercises'); list = store.get().exercises; }
  const found = list.find(e => (e.nomeLower || e.nome?.toLowerCase()) === passo.nomeLower);
  if (found) return found;
  const rec = exerciseRecordFor(escada, passo);
  await db.put('exercises', rec);
  await store.refresh('exercises');
  return rec;
}

/**
 * Atualiza (ou cria) o treino padrão com o exercício atual de cada família.
 * Itens adicionados manualmente pelo usuário são preservados.
 */
async function syncWorkout(p, { createIfMissing = false } = {}) {
  let w = p.workoutId ? await db.getById('workouts', p.workoutId) : null;
  if (!w) {
    if (!createIfMissing) return;
    w = {
      id: newId(),
      nome: PROGRAM_WORKOUT_NAME,
      auto: true,
      itens: [],
      exerciseIds: [],
      criadoEm: new Date().toISOString(),
    };
    p.workoutId = w.id;
  }
  if (!Array.isArray(w.itens)) w.itens = [];

  const ativas = familiasAtivas(p);
  const ativasKeys = new Set(ativas.map(e => e.key));

  // Remove famílias que não se aplicam mais (ex.: sem barra)
  w.itens = w.itens.filter(it => !it.familia || ativasKeys.has(it.familia));

  for (const escada of ativas) {
    const passo = passoAtual(p, escada.key);
    const ex = await ensureExercise(escada, passo);
    const item = {
      exerciseId: ex.id,
      metaSeries: SERIES_ALVO,
      metaReps: passo.faixa[1],
      metaRepsMin: passo.faixa[0],
      familia: escada.key,
    };
    const idx = w.itens.findIndex(it => it.familia === escada.key);
    if (idx >= 0) w.itens[idx] = item;
    else w.itens.push(item);
  }

  w.exerciseIds = w.itens.map(i => i.exerciseId);
  await db.put('workouts', w);
  await store.refresh('workouts');
}

/* ------------------------------------------------------------------ */
/*  API pública                                                        */
/* ------------------------------------------------------------------ */

/** Cria (ou refaz) o programa a partir do teste. `respostas = null` → começar do básico. */
export async function createProgram({ temBarra, respostas }) {
  const anterior = await getProgram();
  const passos = respostas
    ? passosFromTeste({ temBarra, ...respostas })
    : { push: 0, pull: 0, squat: 0, row: 0, dip: 0 };

  const p = {
    version: 1,
    criadoEm: anterior?.criadoEm || new Date().toISOString(),
    temBarra: !!temBarra,
    teste: respostas || null,
    passos,
    workoutId: anterior?.workoutId || null,
    log: anterior?.log || [],
  };
  const agora = new Date().toISOString();
  for (const escada of familiasAtivas(p)) {
    p.passos[escada.key] = clampPasso(escada, p.temBarra, p.passos[escada.key] ?? 0);
    p.log.push({ data: agora, familia: escada.key, de: null, para: p.passos[escada.key], motivo: 'teste' });
  }
  await syncWorkout(p, { createIfMissing: true });
  await saveProgram(p);
  return p;
}

/** Pré-visualização do teste (sem salvar): [{ escada, passo }] */
export function previewProgram({ temBarra, respostas }) {
  const p = { temBarra, passos: respostas ? passosFromTeste({ temBarra, ...respostas }) : {} };
  return familiasAtivas(p).map(escada => ({ escada, passo: passoAtual(p, escada.key) }));
}

function mudar(p, key, delta, motivo) {
  const escada = ESCADA_POR_KEY[key];
  const de = clampPasso(escada, p.temBarra, p.passos[key] ?? 0);
  const para = clampPasso(escada, p.temBarra, de + delta);
  if (para === de) {
    return { key, titulo: escada.titulo, de: escada.passos[de], para: null, limite: delta > 0 ? 'max' : 'min' };
  }
  p.passos[key] = para;
  p.log.push({ data: new Date().toISOString(), familia: key, de, para, motivo });
  return { key, titulo: escada.titulo, de: escada.passos[de], para: escada.passos[para], subiu: para > de };
}

/** Sobe/desce 1 passo nas famílias informadas (feedback "muito fácil/difícil" ou ajuste manual). */
export async function ajustarFamilias(keys, delta, motivo) {
  const p = await getProgram();
  if (!p) return [];
  const mudancas = keys.map(k => mudar(p, k, delta, motivo));
  if (mudancas.some(m => m.para)) {
    await syncWorkout(p);
    await saveProgram(p);
  }
  return mudancas;
}

/**
 * Avalia uma sessão finalizada:
 *  - identifica quais exercícios atuais do programa foram feitos;
 *  - sobe de nível automaticamente se houver SERIES_ALVO séries ≥ topo da faixa.
 * Retorna { familias: [keys feitas], mudancas: [...] }.
 */
export async function avaliarSessao(session) {
  const p = await getProgram();
  if (!p) return { familias: [], mudancas: [] };

  await store.refresh('exercises');
  const nomePorId = new Map(store.get().exercises.map(e => [e.id, e.nomeLower || e.nome?.toLowerCase()]));

  const familias = [];
  const mudancas = [];
  for (const escada of familiasAtivas(p)) {
    const passo = passoAtual(p, escada.key);
    const entry = session.entries.find(en => nomePorId.get(en.exerciseId) === passo.nomeLower);
    if (!entry) continue;
    familias.push(escada.key);

    const alvo = passo.faixa[1];
    const boas = entry.sets.filter(s => (passo.tipo === 'tempo' ? s.tempoSeg : s.reps) >= alvo).length;
    if (boas >= SERIES_ALVO) {
      const m = mudar(p, escada.key, +1, 'auto');
      if (m.para || m.limite) mudancas.push(m);
    }
  }
  if (mudancas.some(m => m.para)) {
    await syncWorkout(p);
    await saveProgram(p);
  }
  return { familias, mudancas };
}

/** Recria o treino padrão se ele tiver sumido (ex.: após importar um backup antigo). */
export async function garantirTreino() {
  const p = await getProgram();
  if (!p) return;
  await syncWorkout(p, { createIfMissing: true });
  await saveProgram(p);
}
