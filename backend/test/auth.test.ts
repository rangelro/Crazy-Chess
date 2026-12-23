import test from 'node:test';
import assert from 'node:assert/strict';
import type { IncomingMessage } from 'node:http';
import { enderecoDe, FilaDeHash, Limitador } from '../src/modules/auth/limites.js';
import { AuthService } from '../src/modules/auth/service.js';
import { TokenService } from '../src/modules/auth/tokens.js';
import { MemoryContaRepository } from '../src/modules/persistence/contas.js';

const id = { userId: 'u1', email: 'u@example.com', sessionId: 's1' };
const tokens = (acesso = 'access-secret', ttl = '15m') => new TokenService(acesso, 'refresh-secret', ttl, '7d');

test('cria e verifica access token', () => {
  const { expiraEm, token, ...lido } = tokens().verifyAccess(tokens().signAccess(id));
  assert.deepEqual(lido, id);
  assert.ok(expiraEm > Date.now());
});
test('rejeita assinatura inválida', () => assert.throws(() => tokens('outro').verifyAccess(tokens().signAccess(id)), /Token inválido/));
test('rejeita token expirado', () => assert.throws(() => tokens().verifyAccess(tokens('access-secret', '-1s').signAccess(id)), /Token expirado/));
test('refresh não serve de access nem com segredos iguais', () => {
  const t = new TokenService('igual', 'igual', '15m', '7d');
  assert.throws(() => t.verifyAccess(t.signRefresh({ ...id, token: 'x' })), /Token inválido/);
});

test('limitador recusa acima do máximo e volta após a janela', () => {
  const l = new Limitador(2, 1000);
  l.consumir('a', 0); l.consumir('a', 0); l.consumir('b', 0);
  assert.throws(() => l.consumir('a', 500), /Muitas tentativas/);
  l.consumir('a', 1000);
  l.liberar('a');
  l.consumir('a', 1000); l.consumir('a', 1000);
  assert.throws(() => l.consumir('a', 1000));
});
test('limitador não cresce sem fim', () => {
  const l = new Limitador(1, 1000, 100);
  for (let i = 0; i < 500; i++) l.consumir(`k${i}`, 0);
  assert.ok((l as any).contagens.size <= 100);
});

test('X-Forwarded-For só vale com proxies declarados', () => {
  const req = { headers: { 'x-forwarded-for': 'forjado, 9.9.9.9' }, socket: { remoteAddress: '::ffff:10.0.0.1' } } as unknown as IncomingMessage;
  assert.equal(enderecoDe(req, 0), '10.0.0.1');
  assert.equal(enderecoDe(req, 1), '9.9.9.9');
});

test('fila de hash respeita a concorrência e recusa o excesso', async () => {
  const fila = new FilaDeHash(2, 3);
  let ativos = 0, pico = 0;
  const tarefa = () => fila.executar(async () => { pico = Math.max(pico, ++ativos); await new Promise((r) => setTimeout(r, 5)); ativos--; });
  const r = await Promise.allSettled(Array.from({ length: 6 }, tarefa));
  assert.equal(pico, 2);
  assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
  await tarefa();
});

test('login compara a senha uma vez para e-mail conhecido, desconhecido e conta só do Google', async () => {
  const contas = new MemoryContaRepository(), auth = new AuthService(contas, 1000, 4);
  await auth.register('Ana', 'ana@x.test', 'segura123');
  await contas.inserir({ id: 'g', nome: 'Gil', email: 'gil@x.test', senhaHash: null, googleId: 'g' });
  const fila = (auth as any).fila, original = fila.executar.bind(fila);
  let comparacoes = 0;
  fila.executar = (tarefa: () => Promise<unknown>) => { comparacoes++; return original(tarefa); };
  for (const email of ['ana@x.test', 'ninguem@x.test', 'gil@x.test']) {
    comparacoes = 0;
    await assert.rejects(auth.login(email, 'errada123'), /incorretos/);
    assert.equal(comparacoes, 1, email);
  }
});

test('refresh: o token anterior vale por instantes; reuso de um antigo encerra a sessão', async () => {
  const contas = new MemoryContaRepository(), auth = new AuthService(contas, 60_000, 4);
  const { id: userId } = await auth.register('Ana', 'ana@x.test', 'segura123');
  const { sessionId, token } = await auth.abrirSessao(userId);
  const [a, b] = await Promise.all([auth.renovarSessao(sessionId, token), auth.renovarSessao(sessionId, token)]) as { token: string }[];
  assert.equal(a.token, b.token);
  assert.ok(await auth.renovarSessao(sessionId, a.token));
  assert.equal(await auth.renovarSessao(sessionId, token), 'reuso');
  assert.equal(await auth.usuarioDaSessao(sessionId, userId), undefined);
});
