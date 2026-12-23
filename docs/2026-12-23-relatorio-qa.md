# Relatório de QA: 23/12/2026

Rodada única sobre o commit do acabamento do tabuleiro e da mão fixa, com testes unitários, integração, mutação, WebSocket hostil e ponta a ponta com dois jogadores.

## Resultado da rodada

| Etapa | Resultado |
| --- | --- |
| Testes existentes | Backend 23/23, frontend 17/17 |
| Perft em 6 posições | 6/6: o gerador de lances está correto |
| Testes novos de regras e cartas | 14 de 28 falharam |
| Testes novos de HTTP e autenticação | 9 de 12 falharam |
| WebSocket hostil | 6 de 23 mensagens derrubavam o servidor |
| Mutação | Backend 46,1% (1767 mutantes), frontend 35,0% (326) |

O índice acima é de antes das correções. Refeito depois delas nos módulos de regras: cartas de 63,8% para 82,5%, jogo de 55,3% para 72,7% e salas de 38,6% para 60,6%. Autenticação, tempo real e frontend não foram medidos de novo.

## Defeitos corrigidos

| Gravidade | Defeito |
| --- | --- |
| Crítico | Mensagem malformada derrubava o servidor |
| Crítico | `promocao` transformava qualquer peça em qualquer lance |
| Crítico | O lugar de quem caía era entregue a outra pessoa |
| Crítico | O WebSocket aceitava jogadores sem login |
| Crítico | Rei com Salto em L era tratado como roque e apagava um peão |
| Crítico | Após uma queda de conexão, a partida ficava parada até recarregar |
| Alto | Reiniciar o Postgres derrubava o backend |
| Alto | Um e-mail gigante travava o servidor |
| Alto | Reviver aceitava casa fora do tabuleiro |
| Alto | Peão com Salto criava ou capturava en passant errado |
| Alto | Peão promovia na própria primeira fileira |
| Alto | Mate era declarado mesmo com Reviver capaz de bloquear |
| Alto | Sem WebGL, o tabuleiro ficava vazio |
| Alto | Clicar no alto da peça 3D escolhia a casa de trás |
| Alto | Recarregar `/game` ou `/login` em produção dava 404 |
| Alto | Sair pelo "voltar" do navegador prendia a partida |
| Médio | Sala inexistente travava a tela; cadastro duplicado; gravações fora de ordem; encerramento preso; janela do Reviver perdida; fim de jogo sem vencedor; logout deixava a partida para outra conta; erros técnicos na tela; salas nunca removidas; cookie sem prazo; CORS incompleto; interface compilada antiga; segredos padrão no Docker |
| Baixo | Sessão local corrompida, contexto WebGL perdido, repetição com en passant impossível, senha longa cortada, login visível para quem já entrou, carta marcada ignorada no lance, `.env` não lido |

## Decisões de regra

- **Afogamento:** quem ainda tem uma carta que cria um lance não está afogado.
- **Reviver:** um peão não pode voltar na última fileira.

## Pendências conhecidas

As três pendências desta rodada foram resolvidas depois, junto com a auditoria de segurança:

- As contas e sessões ficam no Postgres e sobrevivem ao reinício. Sem `DATABASE_URL`, continuam só na memória.
- O login e o cadastro têm limite de tentativas.
- `drizzle-orm`, `drizzle-kit` e `c8` foram removidos: os dois primeiros não eram usados pelo servidor, e o Node já mede cobertura. O `npm audit` não aponta nada.
