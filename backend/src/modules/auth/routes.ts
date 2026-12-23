import { Router, type Request, type Response } from 'express';
import { ErroAuth } from './erro.js';
import type { GoogleVerifier } from './google.js';
import { enderecoDe, Limitador } from './limites.js';
import { normalizarEmail, type AuthService, type PublicUser } from './service.js';
import type { TokenService } from './tokens.js';

const COOKIE = 'refresh_token';
const PATH = '/api/auth';
const MINUTO = 60_000;

export interface OpcoesAuth {
  auth: AuthService;
  tokens: TokenService;
  google: GoogleVerifier | null;
  seguro: boolean;
  proxies: number;
  /** Derruba as conexões de jogo de uma sessão ou de uma conta inteira. */
  desconectar(alvo: { sessionId?: string; userId?: string }): void;
}

function lerCookie(req: Request) {
  const par = (req.headers.cookie ?? '').split(';').map((x) => x.trim()).find((x) => x.startsWith(`${COOKIE}=`));
  return par?.slice(COOKIE.length + 1) ?? '';
}

export function authRoutes({ auth, tokens, google, seguro, proxies, desconectar }: OpcoesAuth) {
  const rotas = Router();
  const porEndereco = new Limitador(60, 5 * MINUTO);
  const cadastros = new Limitador(30, 60 * MINUTO);
  const falhas = new Limitador(8, 10 * MINUTO); // por e-mail e endereço: errar de longe não tranca o dono
  const falhasPorEmail = new Limitador(60, 10 * MINUTO); // tentativas espalhadas por muitos endereços

  const responder = (res: Response, usuario: PublicUser, sessao: { sessionId: string; token: string }, status: number) => {
    const id = { userId: usuario.id, email: usuario.email, sessionId: sessao.sessionId };
    res.cookie(COOKIE, tokens.signRefresh({ ...id, token: sessao.token }), { httpOnly: true, sameSite: 'lax', secure: seguro, path: PATH, maxAge: tokens.duracaoRefresh });
    return res.status(status).json({ usuario, accessToken: tokens.signAccess(id) });
  };
  const entrar = async (res: Response, usuario: PublicUser) => responder(res, usuario, await auth.abrirSessao(usuario.id), 201);

  // A tentativa é contada antes de conferir a senha, para pedidos em paralelo não passarem do limite.
  async function comLimite<T>(req: Request, email: string, conferir: () => Promise<T>): Promise<T> {
    const ip = enderecoDe(req, proxies);
    const chave = `${ip} ${email}`;
    porEndereco.consumir(ip);
    falhas.consumir(chave);
    falhasPorEmail.consumir(email);
    const resultado = await conferir();
    falhas.liberar(chave);
    falhasPorEmail.liberar(email);
    return resultado;
  }

  rotas.get('/config', (_req, res) => res.json({ googleClientId: google?.clientId ?? null }));

  rotas.post('/register', async (req, res) => {
    const ip = enderecoDe(req, proxies);
    porEndereco.consumir(ip);
    cadastros.consumir(ip);
    return entrar(res, await auth.register(req.body?.nome, req.body?.email, req.body?.senha));
  });

  rotas.post('/login', async (req, res) => entrar(res, await comLimite(req, normalizarEmail(req.body?.email), () => auth.login(req.body?.email, req.body?.senha))));

  rotas.post('/google', async (req, res) => {
    if (!google) throw new ErroAuth(503, 'O login com o Google não está configurado.');
    const { credential, senha, assumir } = req.body ?? {};
    porEndereco.consumir(enderecoDe(req, proxies));
    const perfil = await google.verificar(credential);
    const ligar = () => auth.loginGoogle(perfil, { senha, assumir });
    const { usuario, assumida } = await (senha === undefined ? ligar() : comLimite(req, normalizarEmail(perfil.email), ligar));
    if (assumida) desconectar({ userId: usuario.id });
    return entrar(res, usuario);
  });

  rotas.get('/me', async (req, res) => {
    try {
      const { sessionId, userId } = tokens.verifyAccess((req.headers.authorization ?? '').replace(/^Bearer\s+/i, ''));
      const usuario = await auth.usuarioDaSessao(sessionId, userId);
      if (usuario) return res.json({ usuario });
    } catch { /* token inválido ou expirado */ }
    return res.status(401).json({ erro: 'Não autorizado' });
  });

  rotas.post('/refresh', async (req, res) => {
    let cookie;
    try { cookie = tokens.verifyRefresh(lerCookie(req)); } catch { return res.status(401).json({ erro: 'Não autorizado' }); }
    const renovada = await auth.renovarSessao(cookie.sessionId, cookie.token);
    if (renovada === 'reuso') desconectar({ sessionId: cookie.sessionId });
    if (!renovada || renovada === 'reuso') return res.status(401).json({ erro: 'Não autorizado' });
    return responder(res, renovada.usuario, { sessionId: cookie.sessionId, token: renovada.token }, 200);
  });

  rotas.post('/logout', async (req, res) => {
    let sessionId: string | undefined;
    try { ({ sessionId } = tokens.verifyRefresh(lerCookie(req))); } catch { /* já não valia */ }
    if (sessionId) {
      await auth.encerrarSessao(sessionId);
      desconectar({ sessionId });
    }
    res.clearCookie(COOKIE, { path: PATH });
    return res.status(204).end();
  });

  return rotas;
}
