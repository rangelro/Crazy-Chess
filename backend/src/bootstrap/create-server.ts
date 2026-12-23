import express, { type ErrorRequestHandler } from 'express';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { WebSocketServer } from 'ws';
import type { Config } from '../config/config.js';
import { GoogleVerifier } from '../modules/auth/google.js';
import { authRoutes } from '../modules/auth/routes.js';
import { AuthService, ErroAuth } from '../modules/auth/service.js';
import { TokenService } from '../modules/auth/tokens.js';
import { MemoryRoomRepository, PostgresRoomRepository, type RoomRepository } from '../modules/persistence/repository.js';
import { RealtimeGateway } from '../modules/realtime/realtime.js';
import { RoomService } from '../modules/rooms/rooms.js';

const LIMPEZA_MS = 10 * 60 * 1000;
const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../public');

const tratarErro: ErrorRequestHandler = (erro, _req, res, _next) => {
  if (erro instanceof ErroAuth) return void res.status(erro.status).json({ erro: erro.message, ...(erro.codigo ? { codigo: erro.codigo } : {}) });
  if (typeof erro?.status === 'number' && erro.status < 500) return void res.status(erro.status).json({ erro: 'Requisição inválida.' });
  console.error(erro);
  res.status(500).json({ erro: 'Erro interno. Tente novamente.' });
};

export async function createApplication(config: Config, repository?: RoomRepository, google = config.googleClientId ? new GoogleVerifier(config.googleClientId) : null) {
  const app = express();
  const auth = new AuthService();
  const tokens = new TokenService(config.jwtAccessSecret, config.jwtRefreshSecret, config.accessTokenTtl, config.refreshTokenTtl);

  if (config.corsOrigin) app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', config.corsOrigin!);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
    if (req.method !== 'OPTIONS') return next();
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.status(204).end();
  });
  app.use(express.json());
  app.use('/api/auth', authRoutes(auth, tokens, google, config.isProduction));
  app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));
  app.use(express.static(publicDir));
  // As telas são rotas do React: abrir ou recarregar /game direto também precisa do index.html.
  app.get(/^\/(?!api\/|ws|assets\/)[^.]*$/, (_req, res) => res.sendFile('index.html', { root: publicDir }));
  app.use(tratarErro);

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });
  const repo = repository ?? (config.databaseUrl ? new PostgresRoomRepository(new Pool({ connectionString: config.databaseUrl })) : new MemoryRoomRepository());
  if (repo instanceof PostgresRoomRepository) await repo.migrate();
  const realtime = new RealtimeGateway(wss, (token) => auth.get(tokens.verifyAccess(token).userId)?.id);
  const rooms = new RoomService(repo, realtime);
  realtime.attach(rooms);
  await rooms.load();
  const limpeza = setInterval(() => rooms.limparAbandonadas(), LIMPEZA_MS);
  limpeza.unref();

  return {
    app, server, wss, repo, rooms,
    async close() {
      clearInterval(limpeza);
      for (const ws of wss.clients) ws.terminate(); // sem isso o servidor espera cada jogador sair
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      if (server.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
      await rooms.concluirGravacoes();
      await repo.close();
    },
  };
}
