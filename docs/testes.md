# Testes e casos de teste

Atualizado em 23/12/2026, depois da rodada de QA registrada em [2026-12-23-relatorio-qa.md](2026-12-23-relatorio-qa.md).

## Como rodar

| Comando | O que testa | Precisa de |
| --- | --- | --- |
| `npm test` | Regras, cartas, salas, autenticação, HTTP e WebSocket | Nada |
| `DATABASE_URL=... npm test` | O mesmo, mais a gravação no Postgres | Postgres |
| `npm --prefix frontend test` | Módulos do frontend sem tela | Nada |
| `npm run test:e2e` | O jogo compilado, no navegador, com dois jogadores | Google Chrome (ou `CHROME_PATH`) |

Os testes sobem os próprios servidores em portas livres e não usam o banco nem as contas de desenvolvimento. O Google é simulado com um par de chaves gerado na hora.

## Backend (`backend/test`)

### Regras do xadrez: `perft.test.ts`, `game.test.ts`, `regras.test.ts`

| Caso | Resultado esperado |
| --- | --- |
| Contagem de lances (perft) em 6 posições conhecidas | Igual aos valores de referência |
| Roque com e sem direitos; roque de rei com Salto | Torre acompanha o rei; o poder some |
| En passant | Só no lance imediatamente seguinte |
| Promoção | Exige peça válida e só na última fileira da própria cor |
| `promocao` enviada em lance comum | Ignorada: a peça não muda |
| Mate, afogamento, 50 lances, repetição, material insuficiente | Encerram com o resultado certo |
| Mate no 50º lance | Vale o mate |
| Repetição com en passant impossível | Conta como a mesma posição |

### Cartas: `cards.test.ts`, `regras.test.ts`, `rooms.test.ts`

| Caso | Resultado esperado |
| --- | --- |
| Início da partida | Uma carta de cada tipo para cada jogador |
| Partida salva e recarregada | Carta usada não volta |
| Segunda carta no turno, carta fora da mão, fora da vez | Recusada com o motivo |
| Mesma carta de novo na mesma peça | Recusada sem gastar |
| Rei com Salto em L de duas colunas | Não é tratado como roque |
| Peão com Salto na casa de en passant | Não captura peça própria |
| Peão com Salto de duas fileiras | Não abre en passant |
| Salto para a própria primeira fileira | Não promove |
| Marcha Lateral | Não captura nem sai do tabuleiro |
| Reviver fora do tabuleiro ou em casa fracionada | Recusado sem alterar o tabuleiro |
| Reviver peão na última fileira | Recusado |
| Reviver com bispo cravado | Só em casa que continue protegendo o rei |
| Xeque sem lance, mas com Reviver que bloqueia | Não é mate |
| Sem lance, mas com carta que cria um | Não é afogamento |

### Salas e tempo real: `rooms.test.ts`, `realtime.integration.test.ts`, `postgres.integration.test.ts`

| Caso | Resultado esperado |
| --- | --- |
| Socket sem login | Não vê, não cria e não entra em salas |
| Terceiro em sala cheia | Recusado com aviso |
| Lugar de quem caiu | Reservado para a conta |
| Vaga de quem some antes do primeiro lance | Liberada em 2 minutos |
| Uma conta entrando em várias salas em espera | Fica só na última |
| Lance sozinho para manter várias salas | Continua valendo uma sala em espera |
| Mais de 10 partidas em andamento | Recusado |
| Logout | Encerra as conexões da sessão, e só dela |
| Token vencido com a conexão aberta | Conexão encerrada, a menos que se renove |
| Inundação de mensagens | O cliente é desligado e a sala segue |
| Sair antes do primeiro lance | Libera o lugar; sala sem ninguém some |
| Salas abandonadas | Somem em 10 minutos; partidas em andamento, em 24 horas |
| 21 mensagens malformadas | Servidor segue no ar e a sala não muda |
| Gravações simultâneas da mesma sala | Termina gravado o estado mais novo |
| Gravar e carregar no Postgres | Sala, contas e sessões recuperadas; e-mail continua único |

### Contas: `auth.test.ts`, `google.test.ts`, `http.integration.test.ts`, `http.robustez.test.ts`

| Caso | Resultado esperado |
| --- | --- |
| Cadastro, `/me`, refresh e logout | Funcionam; refresh revogado dá 401 |
| Refresh repetido | O anterior vale por 30 segundos; um mais antigo encerra a sessão |
| Senhas erradas em série, inclusive em paralelo | 429 após 8; outro endereço continua entrando |
| E-mail desconhecido no login | Mesma resposta e mesmo trabalho de um conhecido |
| Cadastros em massa | Não atrasam a página; 429 após 30 por hora |
| Pedido vindo de outro site | 403 |
| Cabeçalhos de segurança | Presentes; cookie `Secure` em produção |
| Segredos ausentes, curtos, iguais ou já publicados | O servidor não inicia em produção |
| Compose e imagem | Banco sem porta aberta; aplicação sem root |
| Access usado como refresh e o contrário | 401 |
| Dois cadastros simultâneos do mesmo e-mail | Só um é criado |
| Corpo vazio, tipos errados, JSON inválido | Erro claro em JSON |
| Senha acima de 72 bytes | Recusada, em vez de cortada |
| E-mail patológico de 20 mil caracteres | Não trava o servidor |
| Cookie de sessão | Persiste pelo prazo do refresh |
| Google: conta nova | Criada e com os mesmos JWT |
| Google: credencial ausente, HS256, de outro app, outro emissor, vencida, sem assinatura válida ou e-mail não verificado | 401 |
| Google: e-mail que já tem senha | Pede a senha uma vez; depois entra dos dois jeitos |
| Google: dono do Gmail que não sabe a senha | Fica com a conta; senha e sessões antigas deixam de valer |
| Google fora do ar | 503, com uma única busca de chaves |
| Recarregar `/game` ou `/login` em produção | Devolve a página |

## Frontend (`frontend/src/**/*.test.js`)

| Arquivo | Casos |
| --- | --- |
| `services/socket.test.js` | Só conecta após o servidor aceitar o token; reconecta após queda longa; renova token recusado ou perto de vencer; não disputa com outra aba |
| `services/auth.test.js` | Token só em memória; refresh simultâneo vira uma requisição |
| `game3d/pecas.test.js` | Identidade das peças em lance, captura, roque e promoção |
| `game3d/view.test.js` | Moldura inteira visível em várias proporções de tela |
| `game3d/coordinates.test.js` | Conversão entre casa e posição |

## Ponta a ponta (`e2e`)

| Arquivo | Fluxos |
| --- | --- |
| `contas.e2e.ts` | Cadastro, recarregar, sair, senha errada, login; conta nova, ligação e retomada com Google; outra conta não herda a partida; falha ao sair é avisada |
| `partida.e2e.ts` | Mate com vencedor e perdedor; roque e promoção com captura; Marcha, Salto e recusas; Reviver com o oponente recarregando |
| `conexao.e2e.ts` | Recarregar, queda do socket, "Voltar"; terceiro em sala cheia; reinício do servidor sem perder a partida; sair em outra aba; sala inexistente; duas abas |
| `tabuleiro3d.e2e.ts` | Clique em várias alturas das peças; lance dos dois lados no 3D |

Os três primeiros desligam o WebGL do Chrome, o que também confere a troca automática para o tabuleiro 2D.

## Teste manual do Google

O login real não é automatizado, porque depende de uma conta e da tela do Google. Com `GOOGLE_CLIENT_ID` no `.env`:

1. Em `/login`, o botão "Continuar com o Google" aparece.
2. Entrar com uma conta nova leva à home com o nome dela.
3. Sair e entrar de novo com a mesma conta funciona.
4. Com um e-mail que já tem senha, o jogo pede a senha uma vez.

## Não coberto

Firefox, Safari e celular físico; tela de espectador, que o servidor aceita e a interface não oferece; carga com muitos jogadores; aparência das peças e do tabuleiro, conferida a olho.
