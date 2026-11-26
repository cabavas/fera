Objetivo: Fotos corporais via câmera do celular e comparação entre datas.

Conteúdo e código a produzir:

Tela Fotos:

Botão "Tirar foto" que usa <input type="file" accept="image/*" capture="environment"> (fallback para câmera nativa do celular no PWA). Também permitir escolher da galeria.

Antes de salvar, o usuário escolhe a pose: Frontal, De lado ou De costas. Data é registrada automaticamente (editável).

Compressão client-side da imagem via <canvas> (máx. ~1080px no lado maior, JPEG qualidade ~0.8) antes de salvar como Blob no IndexedDB — obrigatório para não estourar o armazenamento.

Galeria agrupada por data, com filtro por pose.

Comparativo entre 2 dias:

O usuário seleciona Data A e Data B (com atalhos "mais antiga" e "mais recente") e a pose.

Exibir as duas fotos lado a lado (ou slider antes/depois arrastável no mobile) com as datas visíveis.

Permitir baixar/copiar o comparativo (opcional: montar um canvas com as duas imagens lado a lado e oferecer download).

Gerenciamento de armazenamento: exibir uso estimado via navigator.storage.estimate() e permitir excluir fotos com confirmação.

Aviso claro de que as fotos ficam apenas no dispositivo (privacidade).