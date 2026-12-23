import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { aplicar, carta, casa, conteudo, jogar, lance, subirJogo, vez } from './apoio.js';

let jogo: Awaited<ReturnType<typeof subirJogo>>;
before(async () => { jogo = await subirJogo(); });
after(() => jogo.fim());

test('mate do pastor mostra quem venceu e quem perdeu', async () => {
  const mesa = await jogo.par();
  await jogar(mesa, 'e2-e4 e7-e5 f1-c4 b8-c6 d1-h5 g8-f6 h5-f7');
  await mesa.brancas.getByText('Você venceu!').waitFor();
  await mesa.pretas.getByText('Você perdeu').waitFor();
  await mesa.pretas.getByText('Xeque-mate').waitFor();
});

test('roque e promoção com captura', async () => {
  const mesa = await jogo.par();
  await jogar(mesa, 'e2-e4 h7-h5 g1-f3 h5-h4 f1-e2 h4-h3 e1-g1 h3-g2 a2-a3 g2-f1');
  await mesa.pretas.getByRole('button', { name: 'Promover para cavalo' }).click();
  await vez(mesa.brancas);
  assert.equal(await conteudo(mesa.brancas, 'g1'), 'rei branco');
  assert.equal(await conteudo(mesa.brancas, 'f1'), 'cavalo preto');
});

test('cartas: Marcha, Salto, recusas e uma por turno', async () => {
  const mesa = await jogo.par();
  const { brancas, pretas } = mesa;
  await aplicar(brancas, 'Marcha Lateral', 'a1');
  await brancas.getByText('A Marcha Lateral só funciona em peões.').waitFor();
  await carta(brancas, 'Marcha Lateral').click();
  await casa(brancas, 'b1').click();
  await casa(brancas, 'c3').click(); // carta marcada e não aplicada: não pode virar um lance comum
  await brancas.getByText(/ou desmarque a carta/).waitFor();
  await carta(brancas, 'Marcha Lateral').click();
  await jogar(mesa, 'a2-a4 a7-a6');
  await aplicar(brancas, 'Marcha Lateral', 'a4');
  await carta(brancas, 'Marcha Lateral').waitFor({ state: 'detached' });
  await aplicar(brancas, 'Salto do Cavalo', 'a4');
  await brancas.getByText('Você já usou uma carta neste turno.').waitFor();
  await lance(brancas, 'a4', 'b4');
  await aplicar(pretas, 'Salto do Cavalo', 'e8');
  await lance(pretas, 'a6', 'a5');
  await vez(brancas);
  assert.equal(await conteudo(brancas, 'b4'), 'peão branco');
  assert.equal(await carta(brancas, '.').count(), 2);
});

test('Reviver devolve a peça mesmo se o oponente recarregar com a janela aberta', async () => {
  const mesa = await jogo.par();
  const { brancas, pretas } = mesa;
  await jogar(mesa, 'e2-e4 d7-d5 b1-c3 d5-e4');
  await vez(brancas);
  await carta(brancas, 'Reviver Aliado').click();
  await casa(brancas, 'f1').click();
  await brancas.getByRole('button', { name: /^Casa e2,.*destino possível/ }).click();
  await brancas.getByRole('dialog').waitFor();
  await pretas.reload();
  await brancas.getByText('Oponente conectado').waitFor();
  await brancas.getByRole('button', { name: 'Reviver peão' }).click();
  await casa(brancas, 'f1').and(brancas.getByRole('button', { name: 'Casa f1', exact: true })).waitFor();
  assert.equal(await conteudo(brancas, 'e2'), 'peão branco');
  await lance(brancas, 'c3', 'e4');
});
