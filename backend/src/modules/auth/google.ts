import { createPublicKey, type JsonWebKey, type KeyObject } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { ErroAuth, type PerfilGoogle } from './service.js';

const CHAVES_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs';

// Confere o ID token emitido pelo botão do Google. Ele só prova quem é a pessoa; a sessão usa os JWT do próprio jogo.
export class GoogleVerifier {
  private chaves = new Map<string, KeyObject>();
  private buscadoEm = 0;

  constructor(readonly clientId: string, private readonly urlChaves = CHAVES_GOOGLE) {}

  private async chave(kid: string): Promise<KeyObject> {
    const conhecida = this.chaves.get(kid);
    if (conhecida && Date.now() - this.buscadoEm < 60 * 60 * 1000) return conhecida;
    // O Google troca as chaves; um kid novo refaz a busca, no máximo a cada 10 s para não virar alvo de abuso.
    if (Date.now() - this.buscadoEm > 10_000) {
      try {
        const resposta = await fetch(this.urlChaves, { signal: AbortSignal.timeout(5000) });
        if (!resposta.ok) throw new Error(`status ${resposta.status}`);
        const { keys } = await resposta.json() as { keys: (JsonWebKey & { kid: string })[] };
        this.chaves = new Map(keys.map((k) => [k.kid, createPublicKey({ key: k, format: 'jwk' })]));
        this.buscadoEm = Date.now();
      } catch (erro) {
        console.error('Falha ao buscar as chaves do Google:', erro);
        if (!conhecida) throw new ErroAuth(503, 'Não foi possível falar com o Google agora. Tente de novo.');
      }
    }
    const chave = this.chaves.get(kid);
    if (!chave) throw new Error('chave desconhecida');
    return chave;
  }

  async verificar(credential: unknown): Promise<PerfilGoogle> {
    try {
      if (typeof credential !== 'string') throw new Error('credencial ausente');
      const kid = jwt.decode(credential, { complete: true })?.header.kid;
      if (!kid) throw new Error('kid ausente');
      const c = jwt.verify(credential, await this.chave(kid), {
        algorithms: ['RS256'], audience: this.clientId, issuer: ['https://accounts.google.com', 'accounts.google.com'],
      }) as JwtPayload;
      if (!c.sub || typeof c.email !== 'string' || c.email_verified !== true) throw new Error('e-mail não verificado');
      return { googleId: c.sub, email: c.email, nome: typeof c.name === 'string' ? c.name : '' };
    } catch (erro) {
      if (erro instanceof ErroAuth) throw erro;
      throw new ErroAuth(401, 'O login com o Google não pôde ser confirmado. Tente de novo.');
    }
  }
}
