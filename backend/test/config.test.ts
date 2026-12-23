import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readConfig } from '../src/config/config.js';

const A = 'a'.repeat(32), B = 'b'.repeat(32);

test('sem segredos, gera um por execução em desenvolvimento', () => {
  const { jwtAccessSecret, jwtRefreshSecret, ...resto } = readConfig({});
  assert.deepEqual(resto, { port: 3000, databaseUrl: undefined, corsOrigin: undefined, accessTokenTtl: '15m', refreshTokenTtl: '7d', isProduction: false, googleClientId: undefined, proxies: 0 });
  assert.equal(jwtAccessSecret.length, 64);
  assert.notEqual(jwtAccessSecret, jwtRefreshSecret);
  assert.notEqual(jwtAccessSecret, readConfig({}).jwtAccessSecret);
});

test('produção exige segredos longos e diferentes', () => {
  const prod = (JWT_ACCESS_SECRET?: string, JWT_REFRESH_SECRET?: string) => () => readConfig({ NODE_ENV: 'production', JWT_ACCESS_SECRET, JWT_REFRESH_SECRET });
  assert.throws(prod(), /JWT_ACCESS_SECRET é obrigatória/);
  assert.throws(prod(A), /JWT_REFRESH_SECRET é obrigatória/);
  assert.throws(prod('curto', B), /32 caracteres/);
  assert.throws(prod(A, A), /diferentes/);
  assert.equal(prod(A, B)().jwtAccessSecret, A);
});

test('valores já publicados no repositório são recusados em qualquer modo', async () => {
  for (const v of ['desenvolvimento-access-secret-inseguro', 'troque-por-um-segredo-de-access-longo', 'dev-compose-access-secret-change-me']) assert.throws(() => readConfig({ JWT_ACCESS_SECRET: v }), /publicado/);
  const exemplo = await readFile(new URL('../../.env.example', import.meta.url), 'utf8');
  assert.match(exemplo, /^JWT_ACCESS_SECRET=$/m);
  assert.match(exemplo, /^JWT_REFRESH_SECRET=$/m);
});
