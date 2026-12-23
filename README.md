# ♟ Crazy Chess

Jogo de xadrez multiplayer em tempo real com cartas especiais. O frontend React comunica-se por WebSocket com um backend TypeScript modular; as partidas duráveis ficam no Postgres.

## Recursos

- Partidas em tempo real via WebSocket.
- Autenticação por JWT, com e-mail e senha ou conta Google: cadastro, login, sessão renovável e logout.
- Persistência de contas, sessões e salas no Postgres.
- Cartas especiais: cada jogador começa com uma Marcha Lateral, um Salto do Cavalo e um Reviver Aliado, sem reposição.
- Healthcheck HTTP em `GET /health`.
- Frontend responsivo em React, Vite e CSS Modules.

## Arquitetura

```text
backend/src/
  bootstrap/       # Composição HTTP, WebSocket e shutdown
  config/          # Leitura de PORT, DATABASE_URL e CORS_ORIGIN
  modules/
    game/          # Regras puras do tabuleiro e movimentos
    cards/         # Mão inicial e efeitos das cartas
    rooms/         # Casos de uso e autorização das salas
    realtime/      # Adaptador do protocolo WebSocket
    persistence/   # Repositório Postgres, schema e migration
frontend/          # Aplicação React/Vite
```

O backend não usa SQLite. Bases SQLite antigas, se presentes em `data/`, não são lidas nem migradas.

## Requisitos

- Node.js 24 ou superior
- npm
- Postgres 16 ou superior para persistência local
- Docker e Docker Compose

## Desenvolvimento local

Instale as dependências:

```bash
npm install
npm --prefix frontend install
```

Para executar backend e frontend em paralelo, sem Postgres:

```bash
npm run dev
```

- Frontend: `http://localhost:5173`
- Backend/WebSocket: `http://localhost:3000` e `ws://localhost:3000/ws`

Para usar um Postgres local, defina `DATABASE_URL` antes de iniciar:

```bash
DATABASE_URL=postgres://usuario:senha@localhost:5432/crazy_chess npm run dev:backend
```

As tabelas são criadas automaticamente na inicialização. Também é possível criá-las com `npm run db:migrate`.

## Docker Compose

O Compose cria Postgres e a aplicação, já com `DATABASE_URL` configurada. Antes, copie `.env.example` para `.env` e preencha `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` e `POSTGRES_PASSWORD`:

```bash
docker compose up --build
```

- Aplicação: `http://localhost:3001`
- Healthcheck: `http://localhost:3001/health`
- Postgres: acessível só pela aplicação, na rede interna. Os dados ficam no volume `dados`.

Para parar e remover os containers do projeto:

```bash
docker compose down
```

## Produção

```bash
npm run build
NODE_ENV=production DATABASE_URL=postgres://usuario:senha@host:5432/crazy_chess npm start
```

`npm start` executa o JavaScript compilado em `backend/dist`. Defina sempre `NODE_ENV=production`: é o que exige os segredos JWT e marca o cookie de sessão como `Secure`. Os segredos podem ficar no `.env`.

### Variáveis de ambiente

| Variável | Padrão | Descrição |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP e WebSocket. |
| `DATABASE_URL` | — | URL de conexão Postgres. Sem ela, o processo usa repositório em memória. |
| `CORS_ORIGIN` | — | Origem permitida no cabeçalho CORS. |
| `JWT_ACCESS_SECRET` | sorteado a cada início | Assina access tokens. Obrigatório em produção, com ao menos 32 caracteres. |
| `JWT_REFRESH_SECRET` | sorteado a cada início | Assina refresh tokens. Obrigatório em produção e diferente do anterior. |
| `JWT_ACCESS_TTL` | `15m` | Duração do access token. |
| `JWT_REFRESH_TTL` | `7d` | Duração do refresh token. |
| `TRUST_PROXY` | `0` | Quantos proxies seus ficam à frente do servidor. Sem isso, atrás de um proxy, os limites por endereço valem para todos os jogadores juntos. |
| `GOOGLE_CLIENT_ID` | — | Client ID do Google. Sem ele, o botão do Google não aparece. |

Copie `.env.example` para `.env`: o arquivo é lido por `npm run dev`, `npm start` e `docker compose`.

## Autenticação HTTP

`POST /api/auth/register` e `POST /api/auth/login` recebem nome (somente cadastro), e-mail e senha de pelo menos oito caracteres. Ambos retornam um access token; envie-o como `Authorization: Bearer <jwt>` para `GET /api/auth/me`. O refresh token é um cookie `HttpOnly`, `SameSite=Lax` (e `Secure` em produção), rotacionado por `POST /api/auth/refresh` e revogado por `POST /api/auth/logout`.

### Login com Google

O navegador recebe do botão do Google um ID token e o envia para `POST /api/auth/google` (`{ credential }`). O servidor confere assinatura, destinatário, emissor, validade e e-mail verificado, e então emite os mesmos JWT do login por e-mail. A primeira entrada cria a conta. Se o e-mail já tiver conta com senha, a resposta é `409` e o pedido deve ser repetido com `senha` uma única vez para ligar as duas. Quem não sabe a senha pode repetir com `assumir: true`, se o Google administrar o endereço (Gmail ou Google Workspace): a senha antiga e as sessões abertas deixam de valer.

Para configurar, crie no [Google Cloud](https://console.cloud.google.com/auth/clients) um cliente OAuth do tipo **Aplicativo da Web**, adicione as origens do jogo (em desenvolvimento, `http://localhost` e `http://localhost:5173`) e coloque o Client ID em `GOOGLE_CLIENT_ID`. O Client Secret não é usado.

### Sessões e limites

- Cada refresh token vale uma vez. Repetir um antigo encerra a sessão, porque indica cópia do cookie.
- Sair da conta encerra também as conexões de jogo dessa sessão. Uma conexão não passa do vencimento do access token: o cliente envia `AUTENTICAR` com um novo antes disso.
- Login: 8 senhas erradas por e-mail e endereço a cada 10 minutos. Cadastro: 30 por hora por endereço.
- WebSocket: 100 mensagens por segundo, 1 MiB de saída pendente e 60 conexões por endereço.
- Salas: uma em espera e 10 partidas em andamento por conta. A vaga de quem some antes do primeiro lance é liberada em 2 minutos.

Os contadores ficam na memória do processo; com mais de uma instância, cada uma conta em separado.

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm run dev` | Backend em watch e frontend Vite. |
| `npm run dev:backend` | Backend TypeScript em watch. |
| `npm run seed:dev` | Cria duas contas de teste no backend local (repita após reiniciá-lo). |
| `npm run build` | Compila backend e frontend. |
| `npm start` | Inicia o backend compilado. |
| `npm test` | Executa testes unitários e de integração do backend sem Postgres externo. |
| `npm --prefix frontend test` | Executa os testes unitários do frontend. |
| `npm run test:e2e` | Compila e testa o jogo no Chrome, com dois jogadores. |
| `npm run coverage` | Gera cobertura com c8. |
| `npm run db:migrate` | Cria a tabela de salas no Postgres configurado. |

Os casos de teste estão descritos em [docs/testes.md](docs/testes.md).

O teste de persistência Postgres é condicional. Para incluí-lo na suíte, forneça `DATABASE_URL`:

```bash
DATABASE_URL=postgres://usuario:senha@localhost:5432/crazy_chess npm test
```

## Protocolo WebSocket

O endpoint é `/ws`. O backend preserva as ações consumidas pelo frontend:

A primeira mensagem deve ser `AUTENTICAR`; antes dela, qualquer outra ação recebe `ERRO_AUTENTICACAO`. O lugar na sala pertence à conta, mesmo desconectada.

| Cliente → servidor | Payload relevante |
| --- | --- |
| `AUTENTICAR` | `token` (access token) |
| `CRIAR_SALA` | `codigoSala` opcional |
| `ENTRAR_SALA` | `codigoSala`, `forcarEspectador` opcional |
| `LISTAR_SALAS` | — |
| `PEDIR_MOVIMENTOS_VALIDOS` | `origem`, `cartaId` opcional |
| `TENTATIVA_MOVIMENTO` | `origem`, `destino` |
| `USAR_CARTA` | `cartaId`, `origem`, `destino` e `indiceRevivido` quando aplicável |
| `SAIR_SALA` | — |

As principais respostas são `CONEXAO_ESTABELECIDA`, `AUTENTICADO`, `SALAS_ATIVAS`, `SALA_ATRIBUIDA`, `ESTADO_ATUALIZADO`, `MOVIMENTOS_PERMITIDOS`, `SALA_SAIDA`, `ERRO_SALA` e `ERRO_CARTA` (com o motivo da recusa em `mensagem`).


## Prints da aplicação

![Captura de tela 1](docs/prints/Captura_de_tela_20260908_152013.png)

![Captura de tela 2](docs/prints/Captura_de_tela_20260908_152054.png)

