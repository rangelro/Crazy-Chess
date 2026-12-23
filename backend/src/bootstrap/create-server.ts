import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { WebSocketServer } from 'ws';
import type { Config } from '../config/config.js';
import { ErroAuth } from '../modules/auth/erro.js';
import { GoogleVerifier } from '../modules/auth/google.js';
import { enderecoDe, MuitasTentativas } from '../modules/auth/limites.js';
import { authRoutes } from '../modules/auth/routes.js';
import { AuthService } from '../modules/auth/service.js';
import { TokenService } from '../modules/auth/tokens.js';
import { MemoryContaRepository, PostgresContaRepository, type ContaRepository } from '../modules/persistence/contas.js';
import { MemoryRoomRepository, PostgresRoomRepository, type RoomRepository } from '../modules/persistence/repository.js';
import { RealtimeGateway } from '../modules/realtime/realtime.js';
import { RoomService } from '../modules/rooms/rooms.js';

const LIMPEZA_MS = 30_000;
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public');

// Só o próprio jogo e o botão do Google podem rodar código, abrir quadros ou receber dados da página.
const CSP = [
  "default-src 'self'", "script-src 'self' https://accounts.google.com/gsi/client", "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "frame-src https://accounts.google.com/gsi/", "connect-src 'self' https://accounts.google.com/gsi/", "img-src 'self' data: blob: https://*.googleusercontent.com",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

const cabecalhos: RequestHandler = (_req, res, next) => {
  res.set({
    'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups', // o login do Google abre uma janela
  });
  next();
};

const tratarErro: ErrorRequestHandler = (erro, _req, res, _next) => {
  if (erro instanceof MuitasTentativas) res.set('Retry-After', String(erro.segundos));
  if (erro instanceof ErroAuth) return void res.status(erro.status).json({ erro: erro.message, ...(erro.codigo ? { codigo: erro.codigo } : {}) });
  if (typeof erro?.status === 'number' && erro.status < 500) return void res.status(erro.status).json({ erro: 'Requisição inválida.' });
  console.error(erro);
  res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
};

function repositorios(databaseUrl?: string) {
  if (!databaseUrl) return { salas: new MemoryRoomRepository(), contas: new MemoryContaRepository(), migrar: async () => {} };
  const pool = new Pool({ connectionString: databaseUrl });
  const salas = new PostgresRoomRepository(pool), contas = new PostgresContaRepository(pool);
  return { salas, contas, migrar: async () => { await salas.migrate(); await contas.migrate(); } };
}

export interface Dependencias { salas?: RoomRepository; contas?: ContaRepository; google?: GoogleVerifier | null; }

export async function createApplication(config: Config, dependencias: Dependencias = {}) {
  const padrao = repositorios(config.databaseUrl);
  await padrao.migrar();
  const repo = dependencias.salas ?? padrao.salas;
  const google = dependencias.google ?? (config.googleClientId ? new GoogleVerifier(config.googleClientId) : null);
  const proxies = config.proxies ?? 0;
  const app = express();
  const tokens = new TokenService(config.jwtAccessSecret, config.jwtRefreshSecret, config.accessTokenTtl, config.refreshTokenTtl);
  const auth = new AuthService(dependencias.contas ?? padrao.contas, tokens.duracaoRefresh);

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const realtime = new RealtimeGateway(wss, async (token) => {
    const { sessionId, userId, expiraEm } = tokens.verifyAccess(token);
    return await auth.usuarioDaSessao(sessionId, userId) && { sessionId, userId, expiraEm };
  }, (req) => enderecoDe(req, proxies));

  app.disable('x-powered-by');
  app.use(cabecalhos);
  if (config.corsOrigin) app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', config.corsOrigin!);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method !== 'OPTIONS') return next();
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
  });
  // Formulários de outros sites não podem entrar nem sair da conta em nome do jogador.
  app.use('/api', (req, res, next) => {
    if (req.method !== 'GET' && req.headers['sec-fetch-site'] === 'cross-site' && req.headers.origin !== config.corsOrigin) return void res.status(403).json({ erro: 'Origem não permitida.' });
    next();
  });
  app.use(express.json());
  app.use('/api/auth', authRoutes({ auth, tokens, google, seguro: config.isProduction, proxies, desconectar: (alvo) => realtime.desconectar(alvo) }));
  app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.use(express.static(publicDir));
  // As telas são rotas do React: abrir ou recarregar /game direto também precisa do index.html.
  app.get(/^\/(?!api\/|ws|assets\/)[^.]*$/, (_req, res) => res.sendFile('index.html', { root: publicDir }));
  app.use(tratarErro);

  const rooms = new RoomService(repo, realtime);
  realtime.attach(rooms);
  await rooms.load();
  const limpeza = setInterval(() => rooms.limparAbandonadas(), LIMPEZA_MS);
  limpeza.unref();

  return {
    app, server, wss, repo, rooms,
    async close() {
      clearInterval(limpeza);
      realtime.parar();
      for (const ws of wss.clients) ws.terminate(); // sem isso o servidor espera cada jogador sair
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      if (server.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
      await rooms.concluirGravacoes();
      await repo.close();
    },
  };
}
