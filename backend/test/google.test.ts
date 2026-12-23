import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { createApplication } from '../src/bootstrap/create-server.js';
import { GoogleVerifier } from '../src/modules/auth/google.js';

const CLIENTE = 'cliente-de-teste.apps.googleusercontent.com';
const par = generateKeyPairSync('rsa', { modulusLength: 2048 });
const outroPar = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credencial = (claims = {}, opcoes: jwt.SignOptions = {}, chave = par.privateKey) =>
  jwt.sign({ sub: 'g1', email: 'Ana@X.test', email_verified: true, name: 'Ana Google', ...claims }, chave, {
    algorithm: 'RS256', keyid: 'k1', audience: CLIENTE, issuer: 'https://accounts.google.com', expiresIn: '1h', ...opcoes,
  });

const com = (nome: string, corpo: (a: { post: (rota: string, b?: unknown, h?: Record<string, string>) => Promise<Response>; base: string }) => Promise<void>) => test(nome, async () => {
  const chaves = createServer((_req, res) => res.end(JSON.stringify({ keys: [{ ...par.publicKey.export({ format: 'jwk' }), kid: 'k1' }] })));
  await new Promise<void>((r) => chaves.listen(0, r));
  const url = `http://127.0.0.1:${(chaves.address() as { port: number }).port}`;
  const app = await createApplication({ port: 0, jwtAccessSecret: 'a', jwtRefreshSecret: 'r', accessTokenTtl: '15m', refreshTokenTtl: '7d', isProduction: false }, { google: new GoogleVerifier(CLIENTE, url) });
  await new Promise<void>((r) => app.server.listen(0, r));
  const base = `http://127.0.0.1:${(app.server.address() as { port: number }).port}/api/auth/`;
  const post = (rota: string, b: unknown = {}, h = {}) => fetch(base + rota, { method: 'POST', headers: { 'content-type': 'application/json', ...h }, body: JSON.stringify(b) });
  try { await corpo({ post, base }); } finally { await app.close(); chaves.close(); }
});

com('login com Google cria a conta e usa os mesmos JWT do login por e-mail', async ({ post, base }) => {
  const r = await post('google', { credential: credencial() });
  assert.equal(r.status, 201);
  const { usuario, accessToken } = await r.json();
  assert.equal(usuario.email, 'ana@x.test');
  assert.equal((jwt.decode(accessToken) as jwt.JwtPayload).email, 'ana@x.test');
  assert.equal((await fetch(base + 'me', { headers: { authorization: `Bearer ${accessToken}` } })).status, 200);
  assert.equal((await post('refresh', {}, { cookie: r.headers.get('set-cookie')!.split(';')[0] })).status, 200);
  assert.equal((await (await post('google', { credential: credencial() })).json()).usuario.id, usuario.id);
  assert.equal((await post('login', { email: 'ana@x.test', senha: 'qualquer1' })).status, 401);
});

com('credenciais que o Google não assinou para este jogo são recusadas', async ({ post }) => {
  const hs = jwt.sign({ sub: 'g1', email: 'ana@x.test', email_verified: true }, 'segredo', { keyid: 'k1', audience: CLIENTE, issuer: 'https://accounts.google.com' });
  const casos = {
    ausente: undefined, objeto: {}, lixo: 'a.b.c', hs256: hs,
    assinatura: credencial({}, {}, outroPar.privateKey), audiencia: credencial({}, { audience: 'outro-app' }),
    emissor: credencial({}, { issuer: 'https://mal.example' }), expirada: credencial({}, { expiresIn: '-1s' }),
    kid: credencial({}, { keyid: 'k2' }), naoVerificado: credencial({ email_verified: false }),
  };
  for (const [nome, credential] of Object.entries(casos)) assert.equal((await post('google', { credential })).status, 401, nome);
});

com('conta com senha só é ligada ao Google depois de confirmar a senha', async ({ post }) => {
  const conta = (await (await post('register', { nome: 'Ana', email: 'ana@x.test', senha: 'segura123' })).json()).usuario;
  const semSenha = await post('google', { credential: credencial() });
  assert.equal(semSenha.status, 409);
  assert.equal((await semSenha.json()).codigo, 'VINCULAR');
  assert.equal((await post('google', { credential: credencial(), senha: 'errada123' })).status, 401);
  const ligada = await post('google', { credential: credencial(), senha: 'segura123' });
  assert.equal((await ligada.json()).usuario.id, conta.id);
  assert.equal((await post('google', { credential: credencial() })).status, 201);
  assert.equal((await post('login', { email: 'ana@x.test', senha: 'segura123' })).status, 201);
});

com('quem não sabe a senha só assume a conta se o Google for autoridade sobre o e-mail', async ({ post, base }) => {
  await post('register', { nome: 'Intruso', email: 'ana@gmail.com', senha: 'segura123' });
  const intruso = await (await post('login', { email: 'ana@gmail.com', senha: 'segura123' })).json();
  const credential = credencial({ email: 'ana@gmail.com' });
  assert.equal((await (await post('google', { credential })).json()).codigo, 'VINCULAR_OU_ASSUMIR');
  assert.equal((await post('google', { credential, assumir: true })).status, 201);
  assert.equal((await post('login', { email: 'ana@gmail.com', senha: 'segura123' })).status, 401);
  assert.equal((await fetch(base + 'me', { headers: { authorization: `Bearer ${intruso.accessToken}` } })).status, 401);

  await post('register', { nome: 'Bia', email: 'bia@x.test', senha: 'segura123' });
  const externo = credencial({ sub: 'g2', email: 'bia@x.test' });
  assert.equal((await post('google', { credential: externo, assumir: true })).status, 409);
  assert.equal((await post('login', { email: 'bia@x.test', senha: 'segura123' })).status, 201);
});

com('Google fora do ar responde 503 sem repetir a busca a cada pedido', async ({ post }) => {
  let buscas = 0;
  const fora = createServer((_req, res) => { buscas++; res.writeHead(500).end(); });
  await new Promise<void>((r) => fora.listen(0, r));
  const google = new GoogleVerifier(CLIENTE, `http://127.0.0.1:${(fora.address() as { port: number }).port}`);
  for (const r of await Promise.allSettled(Array.from({ length: 5 }, () => google.verificar(credencial())))) assert.equal((r as PromiseRejectedResult).reason.status, 503);
  fora.close();
  assert.equal(buscas, 1);
  assert.equal((await post('google', { credential: credencial() })).status, 201);
});
