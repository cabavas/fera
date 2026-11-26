Objetivo: Registro opcional de peso e medidas corporais.

Conteúdo e código a produzir:

Tela Corpo com duas seções: Peso e Medidas.

Peso: registro opcional por dia (data + peso em kg, até 1 casa decimal). Se já existir registro no dia, ao adicionar deve oferecer substituir/editar. Lista/histórico em ordem cronológica e gráfico de linha simples em SVG (peso × tempo, últimos 90 dias por padrão, com seleção de período).

Medidas: formulário para registrar em um único dia (opcionalmente parcial) os campos: braço (cm), ombro (cm), peito (cm), cintura (cm), coxa (cm). Cada campo é opcional individualmente. Lista histórica por data e gráfico comparativo por medida (uma linha por medida, selecionável).

Comparação rápida: mostrar delta entre o registro mais recente e o anterior por medida (↑/↓ com cor discreta).

Tudo persistido em bodyMetrics, com índice por data; permitir editar/excluir registros com confirmação.