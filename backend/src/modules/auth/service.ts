import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import type { ContaRepository, User } from '../persistence/contas.js';
import { ErroAuth } from './erro.js';
import { FilaDeHash } from './limites.js';

export type PublicUser = Pick<User, 'id' | 'nome' | 'email'>;
/** `autoritativo`: o próprio Google administra esse endereço, então ele prova quem é o dono do e-mail. */
export interface PerfilGoogle { googleId: string; email: string; nome: string; autoritativo: boolean; }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FOLGA_ROTACAO = 30_000;
export const normalizarEmail = (email: unknown) => typeof email === 'string' ? email.trim().toLowerCase().slice(0, 255) : '';
const publico = ({ id, nome, email }: User): PublicUser => ({ id, nome, email });

export class AuthService {
  private readonly fila = new FilaDeHash();
  private readonly hashFicticio: Promise<string>;

  constructor(private readonly contas: ContaRepository, private readonly duracaoSessao: number, private readonly custo = 12) {
    this.hashFicticio = bcrypt.hash(randomUUID(), custo);
  }

  async register(nomeRecebido: unknown, emailRecebido: unknown, senha: unknown): Promise<PublicUser> {
    const nome = typeof nomeRecebido === 'string' ? nomeRecebido.trim() : '';
    const email = normalizarEmail(emailRecebido);
    if (nome.length < 2 || nome.length > 60) throw new ErroAuth(400, 'Informe um nome de 2 a 60 caracteres.');
    // O limite vem antes da expressão regular para uma entrada enorme não prender o servidor.
    if (email.length > 254 || !EMAIL.test(email)) throw new ErroAuth(400, 'Informe um e-mail válido.');
    if (typeof senha !== 'string' || senha.length < 8) throw new ErroAuth(400, 'A senha deve ter ao menos 8 caracteres.');
    if (Buffer.byteLength(senha) > 72) throw new ErroAuth(400, 'A senha é longa demais. Use até 72 caracteres.'); // o bcrypt ignora o excedente
    const emUso = async () => (await this.contas.porEmail(email))?.senhaHash === null
      ? new ErroAuth(409, 'Este e-mail já entra com o Google. Use o botão do Google.') : new ErroAuth(409, 'E-mail já cadastrado.');
    if (await this.contas.porEmail(email)) throw await emUso();
    const senhaHash = await this.fila.executar(() => bcrypt.hash(senha, this.custo));
    const user = { id: randomUUID(), nome, email, senhaHash, googleId: null };
    if (!await this.contas.inserir(user)) throw await emUso(); // outro cadastro terminou durante o hash
    return publico(user);
  }

  async login(email: unknown, senha: unknown): Promise<PublicUser> {
    const user = await this.contas.porEmail(normalizarEmail(email));
    if (!await this.senhaConfere(user, senha)) throw new ErroAuth(401, 'E-mail ou senha incorretos.');
    return publico(user!);
  }

  // Compara mesmo sem conta ou sem senha: o tempo de resposta não pode revelar quais e-mails existem.
  private async senhaConfere(user: User | undefined, senha: unknown) {
    if (typeof senha !== 'string') return false;
    const hash = user?.senhaHash ?? await this.hashFicticio;
    return await this.fila.executar(() => bcrypt.compare(senha, hash)) && !!user?.senhaHash;
  }

  // O e-mail de uma conta com senha nunca foi confirmado, então ligá-la ao Google exige a senha: sem isso, quem
  // cadastrou o e-mail alheio dividiria a conta com o dono. Quem não sabe a senha pode assumir a conta se o Google
  // for autoridade sobre o endereço; a senha antiga e as sessões abertas deixam de valer.
  async loginGoogle(perfil: PerfilGoogle, { senha, assumir }: { senha?: unknown; assumir?: unknown } = {}): Promise<{ usuario: PublicUser; assumida: boolean }> {
    const ligado = await this.contas.porGoogle(perfil.googleId);
    if (ligado) return { usuario: publico(ligado), assumida: false };
    const email = normalizarEmail(perfil.email);
    const existente = await this.contas.porEmail(email);
    if (!existente) {
      const user = { id: randomUUID(), nome: perfil.nome.trim().slice(0, 60) || email.split('@')[0], email, senhaHash: null, googleId: perfil.googleId };
      if (!await this.contas.inserir(user)) throw new ErroAuth(409, 'Esta conta acabou de ser criada. Tente entrar de novo.');
      return { usuario: publico(user), assumida: false };
    }
    if (existente.googleId) throw new ErroAuth(409, 'Este e-mail já está ligado a outra conta Google.');
    if (assumir === true && perfil.autoritativo) {
      await this.contas.atualizar({ ...existente, senhaHash: null, googleId: perfil.googleId });
      await this.contas.removerSessoesDe(existente.id);
      return { usuario: publico(existente), assumida: true };
    }
    if (senha === undefined) {
      throw new ErroAuth(409, 'Este e-mail já tem uma conta com senha. Digite a senha uma vez para ligá-la ao Google.', perfil.autoritativo ? 'VINCULAR_OU_ASSUMIR' : 'VINCULAR');
    }
    if (!await this.senhaConfere(existente, senha)) throw new ErroAuth(401, 'Senha incorreta.');
    await this.contas.atualizar({ ...existente, googleId: perfil.googleId });
    return { usuario: publico(existente), assumida: false };
  }

  async abrirSessao(userId: string) {
    const agora = Date.now();
    await this.contas.limparSessoes(agora);
    const sessao = { id: randomUUID(), userId, token: randomUUID(), anterior: null, trocadaEm: agora, expiraEm: agora + this.duracaoSessao };
    await this.contas.criarSessao(sessao);
    return { sessionId: sessao.id, token: sessao.token };
  }

  /** Conta dona de uma sessão ainda aberta. */
  async usuarioDaSessao(sessionId: string, userId: string): Promise<PublicUser | undefined> {
    const sessao = await this.contas.sessao(sessionId);
    if (!sessao || sessao.userId !== userId || sessao.expiraEm <= Date.now()) return undefined;
    const user = await this.contas.porId(userId);
    return user && publico(user);
  }

  // Cada refresh token vale uma vez. O imediatamente anterior ainda é aceito por instantes (duas abas ao mesmo tempo);
  // qualquer outro indica cópia do cookie, e a sessão inteira é encerrada.
  async renovarSessao(sessionId: string, token: string | undefined): Promise<{ usuario: PublicUser; token: string } | 'reuso' | null> {
    const agora = Date.now();
    let sessao = await this.contas.sessao(sessionId);
    if (sessao?.token === token && sessao && sessao.expiraEm > agora) {
      const nova = { ...sessao, token: randomUUID(), anterior: sessao.token, trocadaEm: agora, expiraEm: agora + this.duracaoSessao };
      sessao = await this.contas.trocarToken(nova) ? nova : await this.contas.sessao(sessionId);
    } else if (sessao && !(sessao.anterior === token && agora - sessao.trocadaEm < FOLGA_ROTACAO)) {
      await this.contas.removerSessao(sessionId);
      return 'reuso';
    }
    const user = sessao && await this.contas.porId(sessao.userId);
    return user ? { usuario: publico(user), token: sessao!.token } : null;
  }

  async encerrarSessao(sessionId: string) { await this.contas.removerSessao(sessionId); }
}
