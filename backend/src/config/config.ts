import { randomBytes } from 'node:crypto';

export interface Config {
  port: number;
  databaseUrl?: string;
  corsOrigin?: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  accessTokenTtl: string;
  refreshTokenTtl: string;
  isProduction: boolean;
  googleClientId?: string;
  proxies?: number;
}

// Valores que já apareceram no repositório: qualquer pessoa poderia assinar tokens com eles.
const PUBLICOS = /^(desenvolvimento-(access|refresh)-secret-inseguro|troque-por-um-segredo-de-(access|refresh)-longo|dev-compose-(access|refresh)-secret-change-me)$/;

function segredo(env: NodeJS.ProcessEnv, nome: string, producao: boolean) {
  const valor = env[nome];
  if (valor && PUBLICOS.test(valor)) throw new Error(`${nome} usa um valor de exemplo publicado no repositório. Gere outro com: openssl rand -hex 32`);
  if (producao && !valor) throw new Error(`${nome} é obrigatória em produção`);
  if (producao && valor!.length < 32) throw new Error(`${nome} deve ter ao menos 32 caracteres`);
  return valor || randomBytes(32).toString('hex'); // fora de produção: um por execução, nunca uma constante do código
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT inválida');
  const proxies = Number(env.TRUST_PROXY || 0);
  if (!Number.isInteger(proxies) || proxies < 0) throw new Error('TRUST_PROXY deve ser o número de proxies à frente do servidor');
  const isProduction = env.NODE_ENV === 'production';
  const jwtAccessSecret = segredo(env, 'JWT_ACCESS_SECRET', isProduction);
  const jwtRefreshSecret = segredo(env, 'JWT_REFRESH_SECRET', isProduction);
  if (jwtAccessSecret === jwtRefreshSecret) throw new Error('JWT_ACCESS_SECRET e JWT_REFRESH_SECRET devem ser diferentes');
  return {
    port,
    databaseUrl: env.DATABASE_URL || undefined,
    corsOrigin: env.CORS_ORIGIN || undefined,
    jwtAccessSecret,
    jwtRefreshSecret,
    accessTokenTtl: env.JWT_ACCESS_TTL || '15m',
    refreshTokenTtl: env.JWT_REFRESH_TTL || '7d',
    isProduction,
    googleClientId: env.GOOGLE_CLIENT_ID || undefined,
    proxies,
  };
}
