Objetivo: CRUD de exercícios e de treinos (templates).

Conteúdo e código a produzir:

Tela Exercícios (acessível a partir de Treinar e/ou Ajustes): listar, buscar por nome/grupo, criar, editar e excluir exercícios.

Campos: nome, grupo muscular (select: Peito, Costas, Pernas, Ombros, Braços, Core, Full Body), tipo de execução (Repetições ou Tempo), notas opcional.

Validação: nome obrigatório e único (case-insensitive), feedback em toast.

Tela Treinos: listar treinos (templates), criar treino nomeado e adicionar exercícios já cadastrados.

Ao montar o treino, permitir ordenar exercícios (drag simples com botões ↑/↓ para mobile) e definir meta opcional de séries e reps por exercício (apenas referência, não obrigatório).

Permitir excluir exercício do treino sem apagar o exercício em si.

Componente reutilizável seletor de exercício (bottom-sheet com busca) usado em outras telas.

Tudo persistido via db.js; a UI deve refletir imediatamente as mudanças.