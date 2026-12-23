import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { codigoDaSala, conteudo, jogar, lance, naHome, subirJogo, vez } from './apoio.js';

let jogo: Awaited<ReturnType<typeof subirJogo>>;
before(async () => { jogo = await subirJogo(); });
after(() => jogo.fim());

test('recarregar, perder o socket e usar Voltar não perdem a partida', async () => {
  const mesa = await jogo.par();
  const { brancas, pretas, codigo } = mesa;
  await jogar(mesa, 'e2-e4 e7-e5');
  await brancas.reload();
  await vez(brancas);
  assert.equal(await conteudo(brancas, 'e4'), 'peão branco');

  await brancas.evaluate(() => (window as any).sockets.at(-1).close());
  await brancas.getByText('Sem conexão. Tentando voltar à partida...').waitFor();
  await lance(brancas, 'g1', 'f3');

  await vez(pretas);
  await pretas.goto(jogo.url);
  await pretas.getByRole('button', { name: `Voltar à sala ${codigo}` }).click();
  assert.equal(await codigoDaSala(pretas), codigo);
  await lance(pretas, 'b8', 'c6');
  await vez(brancas);
});

test('terceiro não entra em sala cheia nem toma o lugar de quem caiu', async () => {
  const { brancas, pretas, codigo } = await jogo.par();
  const intruso = await jogo.abrir();
  await jogo.cadastrar(intruso, 'intruso');
  const tentar = async () => {
    await intruso.getByLabel('Tem um código?').fill(codigo);
    await intruso.getByRole('button', { name: 'Entrar', exact: true }).click();
    await intruso.getByText(`A sala ${codigo} já está cheia.`).waitFor();
  };
  await tentar();
  await brancas.close();
  await pretas.getByText('Aguardando oponente').waitFor();
  await tentar();
});

test('servidor reinicia: a partida continua sem novo login', async () => {
  const mesa = await jogo.par();
  await jogar(mesa, 'd2-d4');
  await jogo.desligar();
  await mesa.pretas.getByText('Sem conexão. Tentando voltar à partida...').waitFor();
  await jogo.ligar();
  await jogar({ brancas: mesa.pretas, pretas: mesa.brancas }, 'd7-d5 c2-c4');
  assert.equal(await conteudo(mesa.pretas, 'c4'), 'peão branco');
});

test('sair da conta em uma aba encerra a partida aberta na outra', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'saida');
  await p.getByRole('button', { name: 'Criar sala' }).click();
  await codigoDaSala(p);
  const outra = await p.context().newPage();
  await outra.goto(jogo.url);
  await naHome(outra);
  await outra.getByRole('button', { name: 'Sair' }).click();
  await p.getByRole('heading', { name: 'Entre na partida' }).waitFor();
});

test('sala que não existe mais e rotas desconhecidas levam à home com aviso', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'perdida');
  await p.evaluate(() => localStorage.setItem('sessao', JSON.stringify({ codigoSala: 'SUMIU', papel: 'branco', email: 'perdida@crazychess.test' })));
  await p.goto(`${jogo.url}/game`);
  await p.getByText('Não deu para voltar à sala SUMIU: Sala não encontrada.').waitFor();
  await p.goto(`${jogo.url}/rooms`);
  await naHome(p);
});

test('abrir a partida em outra aba avisa a primeira', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'duasabas');
  await p.getByRole('button', { name: 'Criar sala' }).click();
  const codigo = await codigoDaSala(p);
  const outra = await p.context().newPage();
  await outra.goto(`${jogo.url}/game`);
  assert.equal(await codigoDaSala(outra), codigo);
  await p.getByText('Esta partida foi aberta em outra aba ou aparelho.').waitFor();
  await p.getByRole('button', { name: 'Jogar aqui' }).click();
  await outra.getByText('Esta partida foi aberta em outra aba ou aparelho.').waitFor();
});
