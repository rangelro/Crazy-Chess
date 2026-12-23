import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { codigoDaSala, credencialGoogle, criarSala, naHome, SENHA, subirJogo } from './apoio.js';

let jogo: Awaited<ReturnType<typeof subirJogo>>;
before(async () => { jogo = await subirJogo(); });
after(() => jogo.fim());

test('cadastro, recarregar, sair, senha errada e login', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'ana');
  await p.reload();
  await naHome(p);
  await p.goto(`${jogo.url}/login`); // quem já entrou não vê o login
  await naHome(p);
  await p.getByRole('button', { name: 'Sair' }).click();
  await p.getByLabel('E-mail').fill('ana@crazychess.test');
  await p.getByLabel('Senha').fill('senha-errada');
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await p.getByText('E-mail ou senha incorretos.').waitFor();
  await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await naHome(p);
});

test('conta nova pelo Google entra, joga e continua após recarregar', async () => {
  const p = await jogo.abrir();
  await p.goto(`${jogo.url}/login`);
  await p.evaluate((c) => { (window as any).credencial = c; }, credencialGoogle('nova@gmail.test', 'Nova Pessoa'));
  await p.getByRole('button', { name: 'Continuar com o Google' }).click();
  await naHome(p);
  await p.getByText('Nova Pessoa').waitFor();
  const codigo = await criarSala(p);
  await p.reload();
  assert.equal(await codigoDaSala(p), codigo);
});

test('conta com senha é ligada ao Google e continua entrando dos dois jeitos', async () => {
  const p = await jogo.abrir();
  const google = async () => {
    await p.evaluate((c) => { (window as any).credencial = c; }, credencialGoogle('bia@crazychess.test'));
    await p.getByRole('button', { name: 'Continuar com o Google' }).click();
  };
  await jogo.cadastrar(p, 'bia');
  await p.getByRole('button', { name: 'Sair' }).click();
  await google();
  await p.getByRole('heading', { name: 'Ligue sua conta ao Google' }).waitFor();
  await p.getByLabel('Senha').fill('senha-errada');
  await p.getByRole('button', { name: 'Ligar e entrar' }).click();
  await p.getByText('Senha incorreta.').waitFor();
  await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Ligar e entrar' }).click();
  await naHome(p);
  await p.getByRole('button', { name: 'Sair' }).click();
  await google();
  await naHome(p);
  await p.getByRole('button', { name: 'Sair' }).click();
  await p.getByLabel('E-mail').fill('bia@crazychess.test');
  await p.getByLabel('Senha').fill(SENHA);
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await naHome(p);
});

test('outra conta no mesmo navegador não herda a partida', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'dono');
  await criarSala(p);
  await p.goto(jogo.url);
  await p.getByRole('button', { name: 'Sair' }).click();
  await jogo.cadastrar(p, 'outra');
  await p.goto(`${jogo.url}/game`);
  await naHome(p);
});

test('dono do Gmail que não sabe a senha fica com a conta', async () => {
  const p = await jogo.abrir();
  await p.request.post(`${jogo.url}/api/auth/register`, { data: { nome: 'Intruso', email: 'dona@gmail.com', senha: SENHA } });
  await p.context().clearCookies();
  await p.goto(`${jogo.url}/login`);
  await p.evaluate((c) => { (window as any).credencial = c; }, credencialGoogle('dona@gmail.com'));
  await p.getByRole('button', { name: 'Continuar com o Google' }).click();
  await p.getByRole('button', { name: 'Usar só o Google' }).click();
  await naHome(p);
});

test('sem servidor, sair avisa em vez de fingir que saiu', async () => {
  const p = await jogo.abrir();
  await jogo.cadastrar(p, 'offline');
  await p.route('**/api/auth/logout', (rota) => rota.abort());
  await p.getByRole('button', { name: 'Sair' }).click();
  await p.getByText('Não foi possível sair da conta. Tente de novo.').waitFor();
});
