// nivel.js — teste de nível (onboarding) que monta o treino padrão automaticamente
import { toast } from './toast.js';
import { escapeHtml, nivelSlug } from './ui.js';
import { OPCOES_TESTE, createProgram, previewProgram, getProgram, metaTexto } from './program.js';

let root = null;
let state = null; // { step, temBarra, respostas: { flexoes, barras, agachamentos }, refazendo }

const PASSOS_TESTE = {
  barra: {
    titulo: 'Você tem uma barra fixa?',
    texto: 'Pode ser barra de porta ou qualquer barra firme onde dê para se pendurar.',
    opcoes: [{ v: 'sim', label: 'Sim, tenho barra' }, { v: 'nao', label: 'Não tenho' }],
  },
  flexoes: {
    titulo: 'Quantas flexões seguidas você consegue?',
    texto: 'Mãos na largura dos ombros, corpo reto da cabeça aos pés, peito quase no chão. ' +
           'Faça o máximo sem parar e com boa forma — não vale joelho no chão.',
    opcoes: OPCOES_TESTE.flexoes,
  },
  barras: {
    titulo: 'Quantas barras (pull-ups) seguidas?',
    texto: 'Pendurado com braços estendidos, puxe até o queixo passar da barra. ' +
           'Se não conseguir nenhuma, tente ficar pendurado por 30 segundos.',
    opcoes: OPCOES_TESTE.barras,
  },
  agachamentos: {
    titulo: 'Quantos agachamentos seguidos?',
    texto: 'Pés na largura dos ombros, desça até a coxa ficar paralela ao chão e suba. ' +
           'Sem pausas longas, ritmo constante.',
    opcoes: OPCOES_TESTE.agachamentos,
  },
};

function sequencia() {
  const seq = ['intro', 'barra', 'flexoes'];
  if (state.temBarra) seq.push('barras');
  seq.push('agachamentos', 'resultado');
  return seq;
}

function progresso() {
  const seq = sequencia().filter(s => s !== 'intro' && s !== 'resultado');
  const i = seq.indexOf(state.step);
  return { atual: i + 1, total: seq.length };
}

function irPara(step) {
  state.step = step;
  render();
  window.scrollTo({ top: 0 });
}

function avancar() {
  const seq = sequencia();
  irPara(seq[seq.indexOf(state.step) + 1]);
}

function voltar() {
  const seq = sequencia();
  const i = seq.indexOf(state.step);
  if (i > 0) irPara(seq[i - 1]);
}

/* ------------------------------------------------------------------ */
/*  Render                                                             */
/* ------------------------------------------------------------------ */

function renderIntro() {
  return `
    <header class="screen-header pt-10">
      <p class="text-[11px] uppercase tracking-[0.18em] text-muted">${state.refazendo ? 'Refazer teste' : 'Bem-vindo'}</p>
      <h1 class="text-3xl font-semibold tracking-tight mt-1">Vamos descobrir<br/>seu nível</h1>
    </header>
    <div class="px-4 space-y-4">
      <div class="card space-y-3">
        <p class="text-sm leading-relaxed">
          Responda <b>4 perguntas rápidas</b>. Com isso o app escolhe o exercício certo de cada
          movimento — flexão, barra, agachamento, remada e mergulho — e monta seu treino.
        </p>
        <p class="text-sm text-muted leading-relaxed">
          Se puder, faça os testes agora (uns 5 minutos), descansando 1–2 min entre eles.
          Se não, responda pela sua melhor estimativa.
        </p>
        ${state.refazendo ? `<p class="text-xs text-muted">Seu histórico é mantido; só os níveis e o treino padrão são recalculados.</p>` : ''}
      </div>
      <div class="card space-y-2">
        <p class="text-[11px] uppercase tracking-[0.14em] text-muted">Como funciona depois</p>
        <ul class="text-sm space-y-1.5">
          <li>• Cada exercício tem uma meta, ex.: <b>3 × 8–12</b>.</li>
          <li>• Fez <b>3 séries no máximo</b> da meta? O app sobe você de nível sozinho.</li>
          <li>• Achou fácil ou difícil demais? É só avisar no fim do treino.</li>
        </ul>
      </div>
      <button class="btn btn-primary w-full py-3.5 text-base" type="button" data-start>Começar teste</button>
      <button class="btn btn-ghost w-full" type="button" data-skip>
        ${state.refazendo ? 'Cancelar' : 'Pular — começar do básico'}
      </button>
    </div>
  `;
}

function renderPergunta(key) {
  const def = PASSOS_TESTE[key];
  const { atual, total } = progresso();
  const selecionado = key === 'barra'
    ? (state.temBarra == null ? null : (state.temBarra ? 'sim' : 'nao'))
    : state.respostas[key];
  return `
    <header class="screen-header pt-6">
      <button class="text-xs text-muted" type="button" data-back>← Voltar</button>
      <div class="test-progress mt-3" aria-label="Pergunta ${atual} de ${total}">
        ${Array.from({ length: total }, (_, i) => `<span class="${i < atual ? 'is-on' : ''}"></span>`).join('')}
      </div>
      <p class="text-[11px] uppercase tracking-[0.18em] text-muted mt-4">Pergunta ${atual} de ${total}</p>
      <h1 class="text-2xl font-semibold tracking-tight mt-1">${escapeHtml(def.titulo)}</h1>
      <p class="text-sm text-muted mt-2 leading-relaxed">${escapeHtml(def.texto)}</p>
    </header>
    <div class="px-4 space-y-2" data-options>
      ${def.opcoes.map(o => `
        <button class="test-option ${selecionado === o.v ? 'is-active' : ''}" type="button" data-v="${escapeHtml(o.v)}">
          ${escapeHtml(o.label)}
        </button>
      `).join('')}
    </div>
  `;
}

function renderResultado() {
  const itens = previewProgram({ temBarra: state.temBarra, respostas: state.respostas });
  return `
    <header class="screen-header pt-6">
      <button class="text-xs text-muted" type="button" data-back>← Voltar</button>
      <p class="text-[11px] uppercase tracking-[0.18em] text-muted mt-4">Resultado</p>
      <h1 class="text-2xl font-semibold tracking-tight mt-1">Seu treino está pronto</h1>
      <p class="text-sm text-muted mt-2">Um exercício por movimento, escolhido pelo seu nível.</p>
    </header>
    <div class="px-4 space-y-2">
      ${itens.map(({ escada, passo }) => `
        <div class="card">
          <div class="flex items-center justify-between gap-2">
            <p class="text-[11px] uppercase tracking-[0.14em] text-muted">${escapeHtml(escada.titulo)}</p>
            <span class="level-chip level-chip--${nivelSlug(passo.nivel)}">${escapeHtml(passo.nivel)}</span>
          </div>
          <p class="font-medium mt-1">${escapeHtml(passo.nome)}</p>
          <p class="text-xs text-muted mt-0.5">Meta: ${metaTexto(passo)}</p>
        </div>
      `).join('')}
      ${state.temBarra ? '' : `
        <p class="text-xs text-muted px-1 pt-1">
          Sem barra fixa: o movimento <b>Barra</b> fica de fora e a remada usa mesa/cadeira.
          Se conseguir uma barra depois, refaça o teste em Ajustes.
        </p>`}
      <button class="btn btn-primary w-full py-3.5 text-base mt-3" type="button" data-create>
        ${state.refazendo ? 'Atualizar meu treino' : 'Criar meu treino'}
      </button>
    </div>
  `;
}

export { nivelSlug };

function render() {
  if (!root || !state) return;
  if (state.step === 'intro') root.innerHTML = renderIntro();
  else if (state.step === 'resultado') root.innerHTML = renderResultado();
  else root.innerHTML = renderPergunta(state.step);
}

/* ------------------------------------------------------------------ */
/*  Ações                                                              */
/* ------------------------------------------------------------------ */

async function concluir(respostas) {
  try {
    await createProgram({ temBarra: state.temBarra ?? true, respostas });
    document.body.classList.remove('is-onboarding');
    toast(state.refazendo ? 'Treino atualizado para o seu nível' : 'Treino criado! Bora treinar 💪', { type: 'success' });
    state = null;
    location.hash = '#/treinar';
  } catch (err) {
    console.error('[nivel] criar programa', err);
    toast(err.userMessage || 'Não foi possível criar o treino.', { type: 'error' });
  }
}

export async function mountNivel(section) {
  root = section;

  if (!section.dataset.ready) {
    section.dataset.ready = '1';
    section.addEventListener('click', async (e) => {
      if (!state) return;
      if (e.target.closest('[data-back]')) { voltar(); return; }
      if (e.target.closest('[data-start]')) { avancar(); return; }
      if (e.target.closest('[data-skip]')) {
        if (state.refazendo) { state = null; location.hash = '#/ajustes'; return; }
        await concluir(null);
        return;
      }
      if (e.target.closest('[data-create]')) { await concluir(state.respostas); return; }

      const opt = e.target.closest('[data-v]');
      if (!opt) return;
      const v = opt.dataset.v;
      if (state.step === 'barra') state.temBarra = v === 'sim';
      else state.respostas[state.step] = v;
      // feedback visual rápido antes de avançar
      opt.classList.add('is-active');
      setTimeout(avancar, 140);
    });
  }

  const existente = await getProgram();
  if (!state) {
    state = {
      step: 'intro',
      temBarra: existente ? existente.temBarra : null,
      respostas: { flexoes: null, barras: null, agachamentos: null },
      refazendo: !!existente,
    };
  }
  document.body.classList.toggle('is-onboarding', !state.refazendo);
  render();
}

/** Usado pelo router para saber se deve abrir o teste no primeiro acesso. */
export async function precisaDoTeste() {
  return !(await getProgram());
}
