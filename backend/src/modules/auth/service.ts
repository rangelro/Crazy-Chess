import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';

export interface User { id: string; nome: string; email: string; senhaHash?: string; googleId?: string; }
export type PublicUser = Pick<User, 'id' | 'nome' | 'email'>;
export interface PerfilGoogle { googleId: string; email: string; nome: string; }

export class ErroAuth extends Error {
  constructor(readonly status: number, mensagem: string, readonly codigo?: string) { super(mensagem); }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizar = (email: unknown) => typeof email === 'string' ? email.trim().toLowerCase() : '';

export class AuthService {
  private users = new Map<string, User>();
  private porEmail = new Map<string, User>();
  private sessions = new Map<string, { userId: string; expiraEm: number }>();

  constructor(private readonly custo = 12, private readonly duracaoSessao = 7 * 24 * 60 * 60 * 1000) {}

  private public({ id, nome, email }: User): PublicUser { return { id, nome, email }; }

  private criar(dados: Omit<User, 'id'>): User {
    const user = { id: randomUUID(), ...dados };
    this.users.set(user.id, user);
    this.porEmail.set(user.email, user);
    return user;
  }

  private exigirEmailLivre(email: string) {
    const existente = this.porEmail.get(email);
    if (existente) throw new ErroAuth(409, existente.senhaHash ? 'E-mail já cadastrado.' : 'Este e-mail já entra com o Google. Use o botão do Google.');
  }

  async register(nomeRecebido: unknown, emailRecebido: unknown, senha: unknown): Promise<PublicUser> {
    const nome = typeof nomeRecebido === 'string' ? nomeRecebido.trim() : '';
    const email = normalizar(emailRecebido);
    if (nome.length < 2 || nome.length > 60) throw new ErroAuth(400, 'Informe um nome de 2 a 60 caracteres.');
    // O limite vem antes da expressão regular para uma entrada enorme não prender o servidor.
    if (email.length > 254 || !EMAIL.test(email)) throw new ErroAuth(400, 'Informe um e-mail válido.');
    if (typeof senha !== 'string' || senha.length < 8) throw new ErroAuth(400, 'A senha deve ter ao menos 8 caracteres.');
    if (Buffer.byteLength(senha) > 72) throw new ErroAuth(400, 'A senha é longa demais. Use até 72 caracteres.'); // o bcrypt ignora o excedente
    this.exigirEmailLivre(email);
    const senhaHash = await bcrypt.hash(senha, this.custo);
    this.exigirEmailLivre(email); // outro cadastro pode ter terminado durante o hash
    return this.public(this.criar({ nome, email, senhaHash }));
  }

  async login(email: unknown, senha: unknown): Promise<PublicUser> {
    const user = this.porEmail.get(normalizar(email));
    if (!await this.senhaConfere(user, senha)) throw new ErroAuth(401, 'E-mail ou senha incorretos.');
    return this.public(user!);
  }

  private async senhaConfere(user: User | undefined, senha: unknown) {
    return !!user?.senhaHash && typeof senha === 'string' && await bcrypt.compare(senha, user.senhaHash);
  }

  // O perfil já chega verificado pelo Google. O e-mail das contas com senha nunca foi confirmado, então
  // ligar as duas exige a senha uma vez: sem isso, quem cadastrou o e-mail alheio dividiria a conta com o dono.
  async loginGoogle(perfil: PerfilGoogle, senha?: unknown): Promise<PublicUser> {
    const ligado = [...this.users.values()].find((u) => u.googleId === perfil.googleId);
    if (ligado) return this.public(ligado);
    const email = normalizar(perfil.email);
    const existente = this.porEmail.get(email);
    if (!existente) return this.public(this.criar({ nome: perfil.nome.trim().slice(0, 60) || email.split('@')[0], email, googleId: perfil.googleId }));
    if (existente.googleId) throw new ErroAuth(409, 'Este e-mail já está ligado a outra conta Google.');
    if (senha === undefined) throw new ErroAuth(409, 'Este e-mail já tem uma conta com senha. Digite a senha uma vez para ligá-la ao Google.', 'VINCULAR');
    if (!await this.senhaConfere(existente, senha)) throw new ErroAuth(401, 'Senha incorreta.', 'VINCULAR');
    existente.googleId = perfil.googleId;
    return this.public(existente);
  }

  get(id: string) { const user = this.users.get(id); return user && this.public(user); }

  createSession(userId: string) {
    const agora = Date.now();
    for (const [id, sessao] of this.sessions) if (sessao.expiraEm <= agora) this.sessions.delete(id);
    const id = randomUUID();
    this.sessions.set(id, { userId, expiraEm: agora + this.duracaoSessao });
    return id;
  }

  consumeSession(id: string) {
    const sessao = this.sessions.get(id);
    this.sessions.delete(id);
    if (!sessao || sessao.expiraEm <= Date.now()) throw new ErroAuth(401, 'Sessão inválida');
    return sessao.userId;
  }

  revoke(id: string) { this.sessions.delete(id); }
}
