# Fera — Diário de Treino (PWA)

App offline-first para registrar treinos (séries/reps ou tempo, sem peso), histórico com calendário,
peso e medidas corporais, e fotos de progresso com comparativo. Tudo fica **apenas no dispositivo**
(IndexedDB); não há servidor nem conta.

Stack: HTML + JavaScript (ES modules, sem build) + Tailwind via CDN + `styles.css`.

## Estrutura

| Arquivo | Função |
| --- | --- |
| `index.html` | Shell do app, meta tags PWA, tab bar |
| `router.js` | Rotas por hash, registro do service worker, erros globais |
| `db.js` | Camada IndexedDB (CRUD, export/import/limpeza em transação única) |
| `store.js` | Estado global com pub/sub |
| `ui.js`, `toast.js` | Bottom-sheet, diálogo de confirmação, toasts |
| `exercises.js`, `exercise-picker.js` | Biblioteca de exercícios e seletor reutilizável |
| `workouts.js` | Tela Treinar e montagem de treinos (templates) |
| `sessions.js` | Sessão ativa (séries, cronômetro, notas, retomada) |
| `history.js` | Histórico, filtros, calendário e estatísticas |
| `body.js` | Peso e medidas, gráficos SVG |
| `photos.js` | Fotos (compressão, galeria, comparativo) |
| `settings.js` | Ajustes: tema, backup, instalação, zona de perigo |
| `seed.js` | Biblioteca inicial: 5 escadas de progressão (flexão, barra, agachamento, remada, mergulho) |
| `program.js` | Programa automático: teste → níveis → treino padrão → progressão |
| `nivel.js` | Tela do teste de nível (primeiro acesso / refazer em Ajustes) |
| `rest-timer.js` | Descanso entre séries: contagem regressiva, alerta sonoro e vibração |
| `service-worker.js` | Cache offline |
| `manifest.json`, `icons/` | Instalação como app |

## Rodar localmente

O app precisa ser servido por HTTP (ES modules e service worker não funcionam em `file://`).

```bash
npx serve .            # ou: python3 -m http.server 8080
```

Abra `http://localhost:3000` (ou a porta indicada). O service worker funciona em `localhost` sem HTTPS.

### Testar no celular na mesma rede

Service worker, câmera e instalação exigem **HTTPS** fora de `localhost`. Opções:

- Publicar (veja Deploy) e abrir a URL HTTPS no celular; ou
- Usar um túnel HTTPS, por exemplo `npx localtunnel --port 3000` ou `cloudflared tunnel --url http://localhost:3000`.

## Deploy

É um site estático: basta publicar a pasta raiz.

**GitHub Pages**

1. Envie o repositório para o GitHub.
2. *Settings → Pages → Build and deployment → Deploy from a branch*, branch `main`, pasta `/ (root)`.
3. Acesse `https://<usuario>.github.io/<repositorio>/`. Todos os caminhos são relativos, então funciona em subpasta.

**Vercel**

```bash
npx vercel          # preview
npx vercel --prod   # produção
```

Sem framework, sem comando de build, diretório de saída `.`.

### Publicar uma nova versão

O service worker serve os arquivos do cache. Ao alterar qualquer arquivo:

1. Incremente `CACHE_VERSION` em `service-worker.js` **e** `APP_VERSION` em `settings.js` (mesmo valor).
2. Se criou um arquivo novo, adicione-o à lista `ASSETS` do service worker.

O novo SW é instalado em segundo plano; o app avisa e a versão nova vale na próxima abertura.

## Programa automático

- No primeiro acesso o app abre o **teste de nível** (tem barra? flexões, barras e agachamentos máximos).
  Remada e mergulho são deduzidos das respostas. Sem barra, o movimento Barra fica de fora e a remada usa mesa/cadeira.
- O resultado escolhe um exercício de cada escada e cria o treino **Meu treino** (3 séries, faixa de reps pelo nível:
  Iniciante 8–15, Intermediário 6–12, Avançado 5–10, Profissional 3–6; negativas 3–8; isometrias em segundos).
- **Subida automática:** ao finalizar uma sessão, se o exercício atual de uma família teve 3 séries no topo da faixa,
  ele é trocado pelo próximo da escada (no treino padrão e nas próximas sessões).
- **Muito fácil / Muito difícil** no resumo da sessão sobe/desce 1 passo nos movimentos feitos; em Treinar → *Ajustar*
  dá para mexer em cada movimento separadamente.
- Treinos personalizados continuam disponíveis em *Treinos personalizados → + Novo*.

## Dados e backup

- Stores do IndexedDB: `exercises`, `workouts`, `sessions`, `bodyMetrics`, `photos`, `settings`.
- **Ajustes → Exportar** gera `fera-backup-AAAA-MM-DD.json`. Fotos são opcionais (em base64; o arquivo fica bem maior).
- **Ajustes → Importar** valida o arquivo, mostra o resumo e **substitui** os dados atuais em uma única
  transação (se algo falhar, nada é alterado). Se o backup não tiver fotos, as fotos atuais são mantidas.
- **Zona de perigo** apaga tudo após dupla confirmação (digitar `APAGAR`).

## Checklist de testes manuais (celular)

**Instalação**
- [ ] Android/Chrome: Ajustes → *Instalar app* abre o prompt; o ícone aparece na tela inicial.
- [ ] iOS/Safari: Compartilhar → *Adicionar à Tela de Início*; abre em tela cheia, sem barra do Safari.
- [ ] Tab bar respeita a área segura (notch / home indicator).

**Offline**
- [ ] Abra o app uma vez online e navegue por todas as abas.
- [ ] Ative o modo avião e feche o app completamente.
- [ ] Reabra: o app carrega com estilos (Tailwind em cache) e aparece o aviso de offline.

**Teste de nível e progressão**
- [ ] Primeiro acesso abre o teste; responda e confira o resultado; *Criar meu treino* mostra o card em Treinar.
- [ ] Responda "Não tenho" barra: o movimento Barra some e a remada fica na mesa/cadeira.
- [ ] Inicie *Meu treino*, faça 3 séries no topo da meta num exercício: os 3 pontinhos acendem.
- [ ] Finalize: o resumo mostra "subiu de nível" e o card de Treinar já exibe o novo exercício.
- [ ] No resumo, toque *Muito difícil*: os exercícios feitos descem 1 passo.
- [ ] Ajustes → *Refazer* teste recalcula os níveis sem apagar o histórico.

**Treinar offline**
- [ ] Crie exercícios (um de repetições e um de tempo) e um treino com ambos; reordene com ↑/↓.
- [ ] Inicie o treino, adicione séries (o campo já vem focado), edite e remova uma série.
- [ ] Use o cronômetro no exercício de tempo; adicione uma nota.
- [ ] Feche o app no meio do treino e reabra: deve oferecer retomar a sessão.
- [ ] Digite as reps de uma série e confirme (Enter ou toque fora): a série ganha ✓ e começa o descanso de 2:00.
- [ ] Use +30s / −30s / Pular; deixe zerar e confira bipe + vibração + aviso.
- [ ] O cronômetro Iniciar/Zerar só aparece em exercícios de tempo (ex.: Dead hang).
- [ ] Ajustes → *Descanso entre séries* muda o tempo padrão.
- [ ] Em Exercícios e no seletor, cada movimento aparece em ordem (1 = mais fácil) com nível e posição (ex.: Avançado · 10/18).
- [ ] Finalize: o resumo mostra séries, reps e duração; a sessão aparece no Histórico e no calendário.

**Corpo**
- [ ] Registre peso; registre de novo no mesmo dia e confirme que oferece substituir.
- [ ] Registre medidas parciais; confira deltas ↑/↓ e os gráficos.

**Fotos**
- [ ] *Tirar foto* abre a câmera traseira; *Galeria* abre o seletor de imagens.
- [ ] Escolha a pose e salve; a foto aparece agrupada por data e o filtro por pose funciona.
- [ ] Comparar: selecione Data A/B (atalhos *mais antiga* / *mais recente*), arraste o slider e baixe o comparativo.
- [ ] Exclua uma foto (com confirmação) e veja o uso de armazenamento atualizar.

**Ajustes**
- [ ] Alterne tema claro/escuro; feche e reabra (o tema persiste).
- [ ] Exporte sem fotos e com fotos; abra o JSON e confira o conteúdo.
- [ ] Apague tudo (digitando `APAGAR`) e importe o backup: os dados voltam.
- [ ] Tente importar um arquivo qualquer: deve aparecer erro e nada ser alterado.
