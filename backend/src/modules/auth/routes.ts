import { Router, type Request, type Response } from 'express';
import { ErroAuth, type AuthService, type PublicUser } from './service.js';
import type { TokenService } from './tokens.js';
import type { GoogleVerifier } from './google.js';

const COOKIE = 'refresh_token';
const PATH = '/api/auth';

function lerCookie(req: Request) {
  const par = (req.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`));
  return par?.slice(COOKIE.length + 1) ?? '';
}

export function authRoutes(auth: AuthService, tokens: TokenService, google: GoogleVerifier | null, seguro: boolean) {
  const rotas = Router();

  const emitir = (res: Response, usuario: PublicUser, status: number) => {
    const refresh = tokens.signRefresh({ userId: usuario.id, email: usuario.email, sessionId: auth.createSession(usuario.id) });
    res.cookie(COOKIE, refresh, { httpOnly: true, sameSite: 'lax', secure: seguro, path: PATH, maxAge: tokens.duracao(refresh) });
    return res.status(status).json({ usuario, accessToken: tokens.signAccess({ userId: usuario.id, email: usuario.email }) });
  };

  rotas.get('/config', (_req, res) => res.json({ googleClientId: google?.clientId ?? null }));

  rotas.post('/register', async (req, res) => emitir(res, await auth.register(req.body?.nome, req.body?.email, req.body?.senha), 201));

  rotas.post('/login', async (req, res) => emitir(res, await auth.login(req.body?.email, req.body?.senha), 201));

  rotas.post('/google', async (req, res) => {
    if (!google) throw new ErroAuth(503, 'O login com o Google não está configurado.');
    return emitir(res, await auth.loginGoogle(await google.verificar(req.body?.credential), req.body?.senha), 201);
  });

  rotas.get('/me', (req, res) => {
    try {
      const usuario = auth.get(tokens.verifyAccess((req.headers.authorization ?? '').replace(/^Bearer\s+/i, '')).userId);
      if (usuario) return res.json({ usuario });
    } catch { /* token inválido ou expirado */ }
    return res.status(401).json({ erro: 'Não autorizado' });
  });

  rotas.post('/refresh', (req, res) => {
    let usuario: PublicUser | undefined;
    try { usuario = auth.get(auth.consumeSession(tokens.verifyRefresh(lerCookie(req)).sessionId ?? '')); } catch { /* sessão inválida */ }
    return usuario ? emitir(res, usuario, 200) : res.status(401).json({ erro: 'Não autorizado' });
  });

  rotas.post('/logout', (req, res) => {
    try { auth.revoke(tokens.verifyRefresh(lerCookie(req)).sessionId ?? ''); } catch { /* já não valia */ }
    res.clearCookie(COOKIE, { path: PATH });
    return res.status(204).end();
  });

  return rotas;
}
