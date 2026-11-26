Objetivo: Configurações, instalação, offline e polimento.

Conteúdo e código a produzir:

Tela Ajustes:

Tema (manter dark como padrão; opcional alternar).

Exportar dados: gerar um .json com todas as stores (exceto blobs de fotos, ou incluir como base64 com aviso de tamanho) e download.

Importar dados (com validação e confirmação de sobrescrita).

Botão "Instalar app" (captura do evento beforeinstallprompt).

Informações de versão e armazenamento usado.

Zona de perigo: apagar todos os dados com dupla confirmação digitando "APAGAR".

Polimento final:

Toasts, modais bottom-sheet, estados vazios amigáveis ("Nenhum treino ainda — crie seu primeiro").

Tratamento de erros global (try/catch em operações IndexedDB com toast).

Verificação de que o app abre offline após o primeiro load (SW cacheando index.html, JS, CSS e CDN do Tailwind — ou baixar o CSS do Tailwind para um arquivo local para garantir offline real).

README.md com passos de execução local (npx serve ou similar), deploy (GitHub Pages/Vercel), e checklist de testes manuais em celular (instalar, treinar offline, tirar foto, comparar, exportar).