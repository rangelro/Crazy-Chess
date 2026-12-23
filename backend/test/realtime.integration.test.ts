import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApplication } from '../src/bootstrap/create-server.js';
import { MemoryRoomRepository } from '../src/modules/persistence/repository.js';

const config = { port: 0, jwtAccessSecret: 'a', jwtRefreshSecret: 'r', accessTokenTtl: '15m', refreshTokenTtl: '7d', isProduction: false };
const e2 = { linha: 6, coluna: 4 }, e4 = { linha: 4, coluna: 4 };

async function preparar() {
  const app = await createApplication(config, new MemoryRoomRepository());
  await new Promise<void>((r) => app.server.listen(0, r));
  const { port } = app.server.address() as { port: number };
  const conta = async (nome: string) => (await (await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nome, email: `${nome}@x.test`, senha: 'segura123' }),
  })).json()).accessToken as string;
  const abrir = async (token?: string) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const msgs: any[] = [];
    ws.on('message', (raw) => msgs.push(JSON.parse(raw.toString())));
    await new Promise((r) => ws.once('open', r));
    const tx = (m: unknown) => ws.send(typeof m === 'string' ? m : JSON.stringify(m));
    // Toda mensagem é tratada em ordem: a resposta a esta garante que as anteriores já foram processadas.
    const sincronizar = async () => { const n = msgs.length; tx({ acao: 'AUTENTICAR' }); while (!msgs.slice(n).some((m) => m.acao === 'ERRO_AUTENTICACAO')) await new Promise((r) => setTimeout(r, 5)); };
    const ultima = (acao: string) => msgs.filter((m) => m.acao === acao).at(-1);
    if (token) tx({ acao: 'AUTENTICAR', token });
    const enviar = async (m: unknown) => { tx(m); await sincronizar(); };
    await sincronizar();
    return { ws, msgs, enviar, ultima };
  };
  return { app, conta, abrir };
}
type Ambiente = Awaited<ReturnType<typeof preparar>>;
const com = (nome: string, corpo: (a: Ambiente) => Promise<void>) => test(nome, { timeout: 10_000 }, async () => {
  const a = await preparar();
  try { await corpo(a); } finally { await a.app.close(); }
});

com('socket sem login não cria nem entra em sala', async ({ abrir }) => {
  const x = await abrir();
  await x.enviar({ acao: 'CRIAR_SALA' });
  await x.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'A' });
  assert.equal(x.ultima('SALA_ATRIBUIDA'), undefined);
  assert.equal(x.ultima('SALAS_ATIVAS'), undefined);
});

com('criar, entrar, mover e recusar terceiro em sala cheia', async ({ conta, abrir }) => {
  const a = await abrir(await conta('ana')), b = await abrir(await conta('bia')), c = await abrir(await conta('caio'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'sala1' });
  assert.equal(a.ultima('SALA_ATRIBUIDA').sala.papel, 'branco');
  await b.enviar({ acao: 'ENTRAR_SALA', codigoSala: ' Sala1 ' });
  assert.equal(b.ultima('SALA_ATRIBUIDA').sala.papel, 'preto');
  await c.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'SALA1' });
  assert.match(c.ultima('ERRO_SALA').mensagem, /cheia/);
  await b.enviar({ acao: 'TENTATIVA_MOVIMENTO', origem: e2, destino: e4 });
  assert.equal(a.ultima('ESTADO_ATUALIZADO').estado.turno, 'branco');
  await a.enviar({ acao: 'PEDIR_MOVIMENTOS_VALIDOS', origem: e2 });
  assert.deepEqual(a.ultima('MOVIMENTOS_PERMITIDOS').movimentos, [e4, { linha: 5, coluna: 4 }]);
  await a.enviar({ acao: 'TENTATIVA_MOVIMENTO', origem: e2, destino: e4 });
  assert.equal(a.ultima('ESTADO_ATUALIZADO').estado.turno, 'preto');
});

com('lugar de quem caiu continua reservado; o dono volta pela conta ou pelo token', async ({ conta, abrir }) => {
  const ana = await conta('ana');
  const a = await abrir(ana), b = await abrir(await conta('bia')), c = await abrir(await conta('caio'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'X' });
  const { tokenJogador } = a.ultima('SALA_ATRIBUIDA').sala;
  await b.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  a.ws.terminate();
  await new Promise((r) => setTimeout(r, 50));
  await c.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X', tokenJogador: 'inventado' });
  assert.equal(c.ultima('SALA_ATRIBUIDA'), undefined);
  const volta = await abrir(ana);
  assert.equal(volta.ultima('SALAS_ATIVAS').salas[0].minhaCor, 'branco');
  await volta.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  assert.equal(volta.ultima('SALA_ATRIBUIDA').sala.papel, 'branco');
  await c.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X', tokenJogador }); // conta recriada após reinício do servidor
  assert.equal(c.ultima('SALA_ATRIBUIDA').sala.papel, 'branco');
});

com('sair antes do primeiro lance libera o lugar; sala sem ninguém some', async ({ conta, abrir }) => {
  const a = await abrir(await conta('ana')), b = await abrir(await conta('bia'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'X' });
  await b.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  await b.enviar({ acao: 'SAIR_SALA' });
  assert.equal(b.ultima('SALAS_ATIVAS').salas[0].corLivre, 'preto');
  await a.enviar({ acao: 'SAIR_SALA' });
  assert.deepEqual(a.ultima('SALAS_ATIVAS').salas, []);
});

com('mensagens malformadas não derrubam o servidor nem alteram a sala', async ({ conta, abrir }) => {
  const a = await abrir(await conta('ana'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'X' });
  const antes = JSON.stringify(a.ultima('ESTADO_ATUALIZADO').estado.tabuleiro);
  const T = 'TENTATIVA_MOVIMENTO', ruim = { toString: 1 };
  for (const m of ['{', 'null', '5', '"x"', '[]', {}, { acao: 'X' }, { acao: T }, { acao: T, origem: e2 }, { acao: T, origem: e2, destino: null },
    { acao: T, origem: { linha: 99, coluna: -3 }, destino: e4 }, { acao: T, origem: { linha: '6', coluna: '4' }, destino: e4 }, { acao: T, origem: { linha: 6.5, coluna: 4 }, destino: e4 },
    { acao: 'PEDIR_MOVIMENTOS_VALIDOS' }, { acao: 'PEDIR_MOVIMENTOS_VALIDOS', cartaId: 'reviver_aliado' }, { acao: 'USAR_CARTA' }, { acao: 'USAR_CARTA', cartaId: '__proto__', origem: e2 },
    { acao: 'USAR_CARTA', cartaId: 'marcha_lateral', origem: { linha: -1, coluna: 44 } }, { acao: 'CRIAR_SALA', codigoSala: 'x'.repeat(1000) }, { acao: 'ENTRAR_SALA', codigoSala: ruim }, { acao: 'ENTRAR_SALA', codigoSala: 'NADA', tokenJogador: ruim }]) await a.enviar(m);
  assert.equal(JSON.stringify(a.ultima('ESTADO_ATUALIZADO').estado.tabuleiro), antes);
});
