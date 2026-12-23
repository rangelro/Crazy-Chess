// Cria duas contas de teste no servidor local. As contas ficam só na memória do backend:
// rode de novo sempre que ele reiniciar.
const contas = [
  { nome: 'Jogador 1', email: 'jogador1@crazychess.test', senha: 'xadrez-teste-1' },
  { nome: 'Jogador 2', email: 'jogador2@crazychess.test', senha: 'xadrez-teste-2' },
];

for (const conta of contas) {
  const resposta = await fetch('http://localhost:3000/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(conta),
  });
  if (!resposta.ok && resposta.status !== 409) throw new Error(`${conta.email}: ${(await resposta.json()).erro}`);
  console.log(`${conta.email}: ${resposta.ok ? 'criada' : 'já existia'}`);
}
