Objetivo: Fundação do app, shell do PWA, navegação e camada de dados.

Conteúdo e código a produzir:

index.html com: meta tags PWA (viewport com viewport-fit=cover, theme-color), link para Tailwind CDN, estrutura de <main> para telas e uma bottom tab bar com 5 abas: Treinar, Histórico, Corpo, Fotos, Ajustes (ícones SVG inline).

manifest.json e service-worker.js (cache-first dos assets do app, estratégia de atualização simples).

db.js — camada IndexedDB com stores:

exercises (id, nome, grupo muscular, tipo: reps ou tempo, notas, criadoEm)

workouts (id, nome, lista de exerciseIds, criadoEm)

sessions (id, workoutId, data ISO, duração opcional, entries: [{exerciseId, sets:[{reps, tempoSeg?}], notas}])

bodyMetrics (id, data ISO, pesoKg?, braçoCm?, ombroCm?, peitoCm?, cinturaCm?, coxaCm?)

photos (id, data ISO, blob, pose: 'frontal'|'lado'|'costas', notas?)

settings (key, value)
Funções CRUD genéricas + helpers getAll, getById, put, delete, queryByIndex. Índices por data (ISO) nas stores de métricas, sessões e fotos.

store.js — estado global simples (objeto + pub/sub) para reatividade manual entre telas.

Router mínimo em JS: troca de telas por hash (#/treinar, #/historico, etc.), com destaque da aba ativa.

Estilos globais em styles.css complementando o Tailwind: scroll suave, safe-area do iPhone (env(safe-area-inset-bottom)), componentes reutilizáveis (card, botão primário/secundário, input, chip, modal bottom-sheet).