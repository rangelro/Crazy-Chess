import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApplication } from '../src/bootstrap/create-server.js';
import { MemoryRoomRepository } from '../src/modules/persistence/repository.js';

const config = { port: 0, jwtAccessSecret: 'a', jwtRefreshSecret: 'r', accessTokenTtl: '15m', refreshTokenTtl: '7d', isProduction: false };
const e2 = { linha: 6, coluna: 4 }, e4 = { linha: 4, coluna: 4 };

async function preparar(extra = {}) {
  const app = await createApplication({ ...config, ...extra }, { salas: new MemoryRoomRepository() });
  await new Promise<void>((r) => app.server.listen(0, r));
  const { port } = app.server.address() as { port: number };
  const conta = async (nome: string) => (await sessao(nome)).token;
  const post = (rota: string, cookie: string) => fetch(`http://127.0.0.1:${port}/api/auth/${rota}`, { method: 'POST', headers: { cookie } });
  const sessao = async (nome: string) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ nome, email: `${nome}@x.test`, senha: 'segura123' }),
    });
    return { token: (await r.json()).accessToken as string, cookie: r.headers.get('set-cookie')!.split(';')[0] };
  };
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
  return { app, conta, sessao, post, abrir };
}
type Ambiente = Awaited<ReturnType<typeof preparar>>;
const com = (nome: string, corpo: (a: Ambiente) => Promise<void>, extra = {}) => test(nome, { timeout: 10_000 }, async () => {
  const a = await preparar(extra);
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

com('lugar de quem caiu continua reservado para a conta', async ({ conta, abrir }) => {
  const ana = await conta('ana');
  const a = await abrir(ana), b = await abrir(await conta('bia')), c = await abrir(await conta('caio'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'X' });
  assert.equal(a.ultima('SALA_ATRIBUIDA').sala.tokenJogador, undefined);
  await b.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  a.ws.terminate();
  await new Promise((r) => setTimeout(r, 50));
  await c.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  assert.equal(c.ultima('SALA_ATRIBUIDA'), undefined);
  const volta = await abrir(ana);
  assert.equal(volta.ultima('SALAS_ATIVAS').salas[0].minhaCor, 'branco');
  await volta.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'X' });
  assert.equal(volta.ultima('SALA_ATRIBUIDA').sala.papel, 'branco');
});

const fechado = (ws: WebSocket) => new Promise<number>((r) => ws.readyState === WebSocket.CLOSED ? r(0) : ws.once('close', r));

com('logout encerra as conexões da sessão, e só dela', async ({ sessao, post, abrir }) => {
  const ana = await sessao('ana'), bia = await sessao('bia');
  const antiga = await abrir(ana.token), outra = await abrir(bia.token);
  await antiga.enviar({ acao: 'CRIAR_SALA', codigoSala: 'X' });
  const renovada = await post('refresh', ana.cookie); // renovar em uma aba não derruba a outra
  assert.equal(antiga.ws.readyState, WebSocket.OPEN);
  const fim = fechado(antiga.ws);
  assert.equal((await post('logout', renovada.headers.get('set-cookie')!.split(';')[0])).status, 204);
  assert.equal(await fim, 4003);
  assert.equal(outra.ws.readyState, WebSocket.OPEN);
  assert.equal((await abrir(ana.token)).ultima('AUTENTICADO'), undefined); // o access token ainda não venceu
});

com('conexão não passa do vencimento do token, a menos que se renove', async ({ sessao, post, abrir }) => {
  const ana = await sessao('ana'), bia = await sessao('bia');
  const parada = await abrir(ana.token), renova = await abrir(bia.token);
  const fim = fechado(parada.ws);
  await new Promise((r) => setTimeout(r, 1000));
  await renova.enviar({ acao: 'AUTENTICAR', token: (await (await post('refresh', bia.cookie)).json()).accessToken });
  assert.equal(await fim, 4003);
  assert.equal(renova.ws.readyState, WebSocket.OPEN);
}, { accessTokenTtl: '2s' });

com('quem não lê ou inunda é desligado sem afetar a sala', async ({ conta, abrir }) => {
  const a = await abrir(await conta('ana')), b = await abrir(await conta('bia'));
  await a.enviar({ acao: 'CRIAR_SALA', codigoSala: 'Q' });
  const recebidas = a.msgs.length, fim = fechado(b.ws);
  for (let i = 0; i < 300; i++) b.ws.send(JSON.stringify({ acao: 'ENTRAR_SALA', codigoSala: 'Q', forcarEspectador: true }));
  await fim;
  assert.ok(a.msgs.length - recebidas < 10, 'repetir a entrada não pode gerar envios para a sala toda');
  await a.enviar({ acao: 'TENTATIVA_MOVIMENTO', origem: e2, destino: e4 });
  assert.equal(a.ultima('ESTADO_ATUALIZADO').estado.turno, 'preto');
});

com('uma conta espera em uma sala só', async ({ conta, abrir }) => {
  const [ana, bia, x] = await Promise.all(['ana', 'bia', 'xis'].map(async (n) => abrir(await conta(n))));
  await ana.enviar({ acao: 'CRIAR_SALA', codigoSala: 'S1' });
  await bia.enviar({ acao: 'CRIAR_SALA', codigoSala: 'S2' });
  await x.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'S1' });
  await x.enviar({ acao: 'ENTRAR_SALA', codigoSala: 'S2' });
  const salas = Object.fromEntries(x.ultima('SALAS_ATIVAS').salas.map((s: any) => [s.codigo, s]));
  assert.equal(salas.S1.corLivre, 'preto');
  assert.equal(salas.S2.minhaCor, 'preto');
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
    { acao: 'USAR_CARTA', cartaId: 'marcha_lateral', origem: { linha: -1, coluna: 44 } }, { acao: 'CRIAR_SALA', codigoSala: 'x'.repeat(1000) }, { acao: 'ENTRAR_SALA', codigoSala: ruim }, { acao: 'AUTENTICAR', token: ruim }]) await a.enviar(m);
  assert.equal(JSON.stringify(a.ultima('ESTADO_ATUALIZADO').estado.tabuleiro), antes);
});
