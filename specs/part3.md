Objetivo: Executar uma sessão de treino e registrar séries/reps.

Conteúdo e código a produzir:

Fluxo "Iniciar treino": usuário escolhe um treino cadastrado (ou monta um treino avulso selecionando exercícios) → abre a tela de sessão ativa.

Na tela de sessão ativa (uma tela por exercício, navegável por tabs/stepper ou lista vertical):

Para cada exercício, botão "+ Série" que adiciona uma linha de série com campo numérico de reps (ou segundos, se o exercício for do tipo Tempo) já focado para digitação rápida.

Permitir editar e remover séries individuais antes de finalizar.

Cronômetro simples opcional (start/pause/reset) por exercício, útil para exercícios de tempo e isometria.

Campo de notas opcional por exercício.

Botão "Finalizar treino" com confirmação: grava uma session com data/hora, workoutId (se houver), e entries contendo cada exercício com sua lista de séries (reps ou segundos). Exibe resumo da sessão (total de séries, total de reps, duração).

Recuperação de sessão em andamento: se o app fechar, ao reabrir deve oferecer retomar a sessão ativa (persistida em settings/localStorage).

Nada de "peso" em nenhum lugar; o tipo de exercício define se a série é reps ou tempo.