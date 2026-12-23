// Sobe o jogo compilado numa porta livre, com um Google simulado, e controla o Chrome instalado na máquina.
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createApplication } from '../backend/src/bootstrap/create-server.js';
import { GoogleVerifier } from '../backend/src/modules/auth/google.js';
import { MemoryContaRepository } from '../backend/src/modules/persistence/contas.js';
import { MemoryRoomRepository } from '../backend/src/modules/persistence/repository.js';

export const SENHA = 'senha-de-teste';
const CLIENTE = 'cliente-de-teste.apps.googleusercontent.com';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = { port: 0, jwtAccessSecret: 'a', jwtRefreshSecret: 'r', accessTokenTtl: '15m', refreshTokenTtl: '7d', isProduction: false };

export const credencialGoogle = (email: string, nome = 'Pessoa Google') => jwt.sign({ sub: `google-${email}`, email, email_verified: true, name: nome }, privateKey, {
  algorithm: 'RS256', keyid: 'k1', audience: CLIENTE, issuer: 'https://accounts.google.com', expiresIn: '1h',
});

export async function subirJogo({ webgl = false } = {}) {
  const chaves = createServer((_req, res) => res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] })));
  await new Promise<void>((r) => chaves.listen(0, r));
  const google = new GoogleVerifier(CLIENTE, `http://127.0.0.1:${(chaves.address() as { port: number }).port}`);
  const salas = new MemoryRoomRepository(), contas = new MemoryContaRepository(); // sobrevivem a um reinício, como o Postgres
  let porta = 0;
  let mesas = 0;
  let app: Awaited<ReturnType<typeof createApplication>>;
  const ligar = async () => {
    app = await createApplication(config, { salas, contas, google });
    await new Promise<void>((r) => app.server.listen(porta, r));
    porta = (app.server.address() as { port: number }).port;
  };
  await ligar();
  const navegador: Browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, channel: process.env.CHROME_PATH ? undefined : 'chrome',
    args: webgl ? ['--use-angle=gl', '--ignore-gpu-blocklist'] : ['--disable-3d-apis'], // sem WebGL o jogo cai para o tabuleiro 2D, que tem botões
  });
  const url = `http://localhost:${porta}`;

  async function abrir(viewport = webgl ? { width: 1120, height: 560 } : { width: 1366, height: 768 }) {
    const contexto = await navegador.newContext({ viewport });
    await contexto.addInitScript(() => {
      const Original = window.WebSocket;
      (window as any).sockets = [];
      window.WebSocket = class extends Original { constructor(u: string) { super(u); (window as any).sockets.push(this); } } as typeof WebSocket;
    });
    await contexto.route('https://accounts.google.com/gsi/client', (rota) => rota.fulfill({
      contentType: 'text/javascript',
      body: `window.google={accounts:{id:{initialize:o=>window.cb=o.callback,renderButton:el=>{const b=document.createElement('button');b.type='button';b.textContent='Continuar com o Google';b.onclick=()=>window.cb({credential:window.credencial});el.replaceChildren(b);}}}};`,
    }));
    const pagina = await contexto.newPage();
    pagina.setDefaultTimeout(webgl ? 20_000 : 6000); // numa máquina sem placa de vídeo o 3D é bem mais lento
    return pagina;
  }

  async function cadastrar(pagina: Page, nome: string) {
    await pagina.goto(`${url}/registro`);
    await pagina.getByLabel('Nome').fill(nome);
    await pagina.getByLabel('E-mail').fill(`${nome}@crazychess.test`);
    await pagina.getByLabel('Senha').fill(SENHA);
    await pagina.getByRole('button', { name: 'Criar conta' }).click();
    await naHome(pagina);
  }

  return {
    url, abrir, cadastrar,
    async par() {
      const [brancas, pretas] = await Promise.all([abrir(), abrir()]);
      mesas++;
      await Promise.all([cadastrar(brancas, `branca${mesas}`), cadastrar(pretas, `preta${mesas}`)]);
      const codigo = await criarSala(brancas);
      await entrarNaSala(pretas, codigo);
      await brancas.getByText('Oponente conectado').waitFor();
      return { brancas, pretas, codigo };
    },
    desligar: () => app.close(),
    ligar,
    async fim() { await navegador.close(); await app.close(); chaves.close(); },
  };
}

export const naHome = (p: Page) => p.getByRole('heading', { name: 'Xadrez com cartas na manga' }).waitFor();
export const codigoDaSala = async (p: Page) => (await p.locator('dt:text-is("Sala") + dd').innerText()).trim();

export async function criarSala(p: Page) {
  await p.getByRole('button', { name: 'Criar sala' }).click();
  return codigoDaSala(p);
}

export async function entrarNaSala(p: Page, codigo: string) {
  await p.getByLabel('Tem um código?').fill(codigo);
  await p.getByRole('button', { name: 'Entrar', exact: true }).click();
  await codigoDaSala(p);
}

export const casa = (p: Page, nome: string) => p.getByRole('button', { name: new RegExp(`^Casa ${nome}(,|$)`) });
export const conteudo = async (p: Page, nome: string) => (await casa(p, nome).getAttribute('aria-label'))!.split(', ')[1] ?? 'vazia';
export const vez = (p: Page) => p.getByText('Sua vez de jogar').waitFor();

export async function lance(p: Page, de: string, para: string) {
  await vez(p);
  await casa(p, de).click();
  await p.getByRole('button', { name: new RegExp(`^Casa ${para},.*destino possível`) }).click();
}

// Lances alternados, começando pelas brancas: 'e2-e4'.
export async function jogar({ brancas, pretas }: { brancas: Page; pretas: Page }, lances: string) {
  for (const [i, l] of lances.split(' ').entries()) {
    const [de, para] = l.split('-');
    await lance(i % 2 ? pretas : brancas, de, para);
  }
}

export const carta = (p: Page, nome: string) => p.locator('aside').getByRole('button', { name: new RegExp(nome) });
export async function aplicar(p: Page, nome: string, em: string) {
  await vez(p);
  await carta(p, nome).click();
  await casa(p, em).click();
  await p.getByRole('button', { name: 'Aplicar na peça' }).click();
}
