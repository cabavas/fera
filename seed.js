// seed.js — biblioteca inicial de exercícios (calistenia) organizada em escadas de progressão.
// A ordem dentro de cada família é a ordem de progressão (do mais fácil ao mais difícil).
import { db, newId } from './db.js';

const SEED_KEY = 'seedExercisesV1';

/** Faixa de repetições padrão por nível. O topo da faixa é a meta para subir de nível. */
export const FAIXA_POR_NIVEL = {
  Iniciante:     [8, 15],
  Intermediário: [6, 12],
  Avançado:      [5, 10],
  Profissional:  [3, 6],
};
export const SERIES_ALVO = 3;

// Helpers de declaração
const NEG = { faixa: [3, 8] };                    // negativas: poucas reps, descida lenta
const ISO = { tipo: 'tempo', faixa: [5, 10] };    // isometrias curtas (segundos)
const BARRA = { barra: true };                    // exige barra fixa

const FAMILIAS_DEF = [
  {
    key: 'push', titulo: 'Flexão', familia: 'Push-up (Flexão de braços)', grupo: 'Peito', equip: 'nenhum equipamento',
    niveis: {
      Iniciante: [
        'Flexão na parede',
        'Flexão inclinada (mãos em sofá/cama)',
        'Flexão com joelhos apoiados',
        ['Flexão — negativas excêntricas (só descida controlada)', NEG],
      ],
      Intermediário: [
        'Flexão padrão (militar)',
        'Flexão diamante (tríceps)',
        'Flexão com pés elevados (decline)',
        'Flexão com pausa de 2s no fundo',
        'Flexão wide (pegada aberta)',
      ],
      Avançado: [
        'Flexão arqueiro (archer)',
        'Flexão pseudo-planche',
        'Flexão spiderman',
        'Flexão declinada profunda',
        'Flexão explosiva (palmas)',
      ],
      Profissional: [
        'Flexão a uma mão',
        'Flexão 90° (90-degree)',
        'Flexão superman',
        'Planche push-up',
      ],
    },
  },
  {
    key: 'pull', titulo: 'Barra', familia: 'Pull-up (Barra fixa)', grupo: 'Costas', equip: 'barra de porta',
    niveis: {
      Iniciante: [
        ['Dead hang (suspensão passiva)', { tipo: 'tempo', faixa: [20, 45], ...BARRA }],
        ['Scapular pull-up (puxada escapular)', BARRA],
        ['Barra — negativas excêntricas (só descida)', { ...NEG, ...BARRA }],
        ['Australian pull-up na barra (corpo inclinado)', BARRA],
      ],
      Intermediário: [
        ['Chin-up (pegada supinada)', BARRA],
        ['Pull-up assistida com elástico', BARRA],
        ['Barra — isométrica no topo (5–10s)', { ...ISO, ...BARRA }],
        ['Pull-up parcial (meia amplitude)', BARRA],
      ],
      Avançado: [
        ['Pull-up pronada completa', BARRA],
        ['Archer pull-up', BARRA],
        ['Commando pull-up (pegada neutra)', BARRA],
        ['L-sit pull-up', BARRA],
      ],
      Profissional: [
        ['Typewriter pull-up', BARRA],
        ['One-arm pull-up (a uma mão)', BARRA],
        ['Muscle-up', BARRA],
        ['One-arm muscle-up', BARRA],
      ],
    },
  },
  {
    key: 'squat', titulo: 'Agachamento', familia: 'Squat (Agachamento)', grupo: 'Pernas', equip: 'nenhum equipamento',
    niveis: {
      Iniciante: [
        'Agachamento no banco/caixa',
        'Agachamento assistido (segurando na parede ou maçaneta)',
        'Agachamento parcial controlado',
      ],
      Intermediário: [
        'Agachamento padrão',
        'Agachamento sumô',
        'Agachamento com pausa de 3s no fundo',
        'Agachamento com elevação de calcanhares (toes elevated)',
      ],
      Avançado: [
        'Agachamento búlgaro (cadeira)',
        'Pistola assistida (segurando na parede/porta)',
        'Sissy squat assistido',
        'Jump squat profundo',
      ],
      Profissional: [
        'Pistola (Pistol Squat) completa',
        'Shrimp squat',
        'Sissy squat completo',
        'Agachamento com salto máximo',
      ],
    },
  },
  {
    key: 'row', titulo: 'Remada', familia: 'Row (Remada)', grupo: 'Costas', equip: 'barra de porta (ou mesa/cadeira nas versões iniciais)',
    niveis: {
      Iniciante: [
        'Remada na mesa (inverted row alto)',
        'Remada na cadeira',
        ['Remada na barra em pé (corpo quase vertical)', BARRA],
        ['Remada — negativas excêntricas', { ...NEG, ...BARRA }],
      ],
      Intermediário: [
        ['Inverted row na barra (corpo horizontal)', BARRA],
        ['Inverted row com pegada supinada', BARRA],
        ['Inverted row com pausa de 2s no topo', BARRA],
        ['Inverted row com pés recuados', BARRA],
      ],
      Avançado: [
        ['Inverted row com pés elevados (cadeira)', BARRA],
        ['Archer row', BARRA],
        ['Inverted row com toque no ombro alternado', BARRA],
        ['Remada na barra a uma mão assistida', BARRA],
      ],
      Profissional: [
        ['Front lever row (tuck)', BARRA],
        ['One-arm inverted row', BARRA],
        ['Front lever row completo', BARRA],
        ['Remada na barra com pausa em front lever', BARRA],
      ],
    },
  },
  {
    key: 'dip', titulo: 'Mergulho', familia: 'Dip (Mergulho)', grupo: 'Braços', equip: 'paralelas ou cadeira',
    niveis: {
      Iniciante: [
        'Bench dip na cadeira (joelhos flexionados)',
        'Bench dip com pernas estendidas',
        ['Bench dip — negativas excêntricas', NEG],
      ],
      Intermediário: [
        'Paralelas — parcial (meia amplitude)',
        ['Paralelas — negativas excêntricas', NEG],
        ['Paralelas — isométrica no fundo (5–10s)', ISO],
      ],
      Avançado: [
        'Paralelas — dip completo',
        'Dip com pausa de 2s no fundo',
        'L-sit dip (pernas em L)',
        'Dip com elevação de joelhos',
      ],
      Profissional: [
        'Russian dip',
        'Korean dip',
        'One-arm dip (parcial)',
        'Dip com transição para muscle-up',
      ],
    },
  },
];

/**
 * Escadas normalizadas: { key, titulo, familia, grupo, equip, passos: [{ nome, nomeLower, nivel, tipo, faixa, barra }] }
 */
export const ESCADAS = FAMILIAS_DEF.map(f => {
  const passos = [];
  for (const [nivel, itens] of Object.entries(f.niveis)) {
    for (const item of itens) {
      const [nome, opts = {}] = Array.isArray(item) ? item : [item];
      passos.push({
        nome,
        nomeLower: nome.toLowerCase(),
        nivel,
        tipo: opts.tipo || 'reps',
        faixa: opts.faixa || FAIXA_POR_NIVEL[nivel],
        barra: !!opts.barra,
      });
    }
  }
  const { niveis, ...rest } = f;
  return { ...rest, passos };
});

export const ESCADA_POR_KEY = Object.fromEntries(ESCADAS.map(e => [e.key, e]));

/** Monta o registro de exercício (store `exercises`) para um passo de escada. */
export function exerciseRecordFor(escada, passo, now = new Date().toISOString()) {
  return {
    id: newId(),
    nome: passo.nome,
    nomeLower: passo.nomeLower,
    grupo: escada.grupo,
    tipo: passo.tipo,
    notas: `${escada.familia} · ${passo.nivel} · ${escada.equip}`,
    criadoEm: now,
    seed: true,
  };
}

export function buildSeedExercises() {
  const now = new Date().toISOString();
  return ESCADAS.flatMap(e => e.passos.map(p => exerciseRecordFor(e, p, now)));
}

/**
 * Cadastra a biblioteca inicial uma única vez por instalação.
 * Não sobrescreve nem duplica exercícios com o mesmo nome (case-insensitive).
 * Se o usuário excluir exercícios depois, eles não voltam (o flag fica salvo).
 */
export async function seedExercisesIfNeeded() {
  const flag = await db.getById('settings', SEED_KEY);
  if (flag?.value) return 0;

  const existing = await db.getAll('exercises');
  const taken = new Set(existing.map(e => (e.nomeLower || e.nome || '').toLowerCase()));
  let added = 0;
  for (const ex of buildSeedExercises()) {
    if (taken.has(ex.nomeLower)) continue;
    await db.put('exercises', ex);
    taken.add(ex.nomeLower);
    added++;
  }
  await db.put('settings', { key: SEED_KEY, value: new Date().toISOString() });
  return added;
}

/* ------------------------------------------------------------------ */
/*  Posição de um exercício na escada (para mostrar a ordem ao usuário) */
/* ------------------------------------------------------------------ */

const INFO_POR_NOME = new Map();
ESCADAS.forEach((escada, ordemFamilia) => {
  escada.passos.forEach((passo, idx) => {
    INFO_POR_NOME.set(passo.nomeLower, { escada, passo, idx, total: escada.passos.length, ordemFamilia });
  });
});

/** { escada, passo, idx, total, ordemFamilia } ou null para exercícios criados pelo usuário. */
export function infoEscada(ex) {
  if (!ex) return null;
  return INFO_POR_NOME.get(ex.nomeLower || String(ex.nome || '').toLowerCase()) || null;
}

/** Ordena: exercícios das escadas (por movimento e dificuldade) primeiro, depois os do usuário (A–Z). */
export function compararPorEscada(a, b) {
  const ia = infoEscada(a), ib = infoEscada(b);
  if (ia && ib) return (ia.ordemFamilia - ib.ordemFamilia) || (ia.idx - ib.idx);
  if (ia) return -1;
  if (ib) return 1;
  return (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
}
