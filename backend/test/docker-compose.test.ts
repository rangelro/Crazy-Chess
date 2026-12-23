import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const ler = (nome: string) => readFile(new URL(`../../${nome}`, import.meta.url), 'utf8');

test('Compose exige os segredos e não expõe o Postgres', async () => {
  const compose = await ler('docker-compose.yml');
  for (const nome of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'POSTGRES_PASSWORD']) assert.match(compose, new RegExp(`${nome}: \\$\\{${nome}:\\?`));
  assert.doesNotMatch(compose, /5432:5432/);
});

test('imagem final não roda como root', async () => {
  const final = (await ler('Dockerfile')).split(/^FROM /m).at(-1)!;
  assert.match(final, /^USER node$/m);
});
