import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';

type Tipo = 'access' | 'refresh';
export interface Identidade { userId: string; email: string; sessionId: string; }
export interface Verificado extends Identidade { token?: string; expiraEm: number; }

export class TokenService {
  constructor(private accessSecret: string, private refreshSecret: string, private accessTtl: string, private refreshTtl: string) {}

  signAccess(id: Identidade) { return this.assinar('access', id, this.accessSecret, this.accessTtl); }
  signRefresh(id: Identidade & { token: string }) { return this.assinar('refresh', id, this.refreshSecret, this.refreshTtl); }
  verifyAccess(token: string) { return this.verificar('access', token, this.accessSecret); }
  verifyRefresh(token: string) { return this.verificar('refresh', token, this.refreshSecret); }

  /** Validade do refresh token, em milissegundos. */
  get duracaoRefresh() {
    const { iat, exp } = jwt.decode(jwt.sign({}, 'x', { expiresIn: this.refreshTtl as SignOptions['expiresIn'] })) as JwtPayload;
    return (exp! - iat!) * 1000;
  }

  // O tipo vai no token para um refresh nunca servir de access, mesmo que alguém configure segredos iguais.
  private assinar(tipo: Tipo, claims: object, segredo: string, ttl: string) {
    return jwt.sign({ ...claims, tipo }, segredo, { expiresIn: ttl as SignOptions['expiresIn'] });
  }

  private verificar(tipo: Tipo, token: string, segredo: string): Verificado {
    try {
      const c = jwt.verify(token, segredo, { algorithms: ['HS256'] }) as JwtPayload;
      if (c.tipo !== tipo || [c.userId, c.email, c.sessionId].some((x) => typeof x !== 'string')) throw new Error();
      return { userId: c.userId, email: c.email, sessionId: c.sessionId, token: c.token, expiraEm: c.exp! * 1000 };
    } catch (e) {
      throw new Error(e instanceof jwt.TokenExpiredError ? 'Token expirado' : 'Token inválido');
    }
  }
}
