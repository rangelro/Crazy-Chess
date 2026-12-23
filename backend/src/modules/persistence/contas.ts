import type { Pool } from 'pg';

export interface User { id: string; nome: string; email: string; senhaHash: string | null; googleId: string | null; }
// `token` muda a cada renovação; o anterior vale por instantes, para duas abas renovando ao mesmo tempo.
export interface Sessao { id: string; userId: string; token: string; anterior: string | null; trocadaEm: number; expiraEm: number; }

export interface ContaRepository {
  porId(id: string): Promise<User | undefined>;
  porEmail(email: string): Promise<User | undefined>;
  porGoogle(googleId: string): Promise<User | undefined>;
  /** Devolve false se o e-mail ou a conta Google já estiverem em uso. */
  inserir(user: User): Promise<boolean>;
  atualizar(user: User): Promise<void>;
  criarSessao(sessao: Sessao): Promise<void>;
  sessao(id: string): Promise<Sessao | undefined>;
  /** Troca o token só se ele ainda for `sessao.anterior`; devolve false se outro pedido trocou antes. */
  trocarToken(sessao: Sessao): Promise<boolean>;
  removerSessao(id: string): Promise<void>;
  removerSessoesDe(userId: string): Promise<void>;
  limparSessoes(agora: number): Promise<void>;
}

export class MemoryContaRepository implements ContaRepository {
  private users = new Map<string, User>();
  private sessoes = new Map<string, Sessao>();

  private achar(teste: (u: User) => boolean) { const u = [...this.users.values()].find(teste); return u && { ...u }; }
  async porId(id: string) { const u = this.users.get(id); return u && { ...u }; }
  async porEmail(email: string) { return this.achar((u) => u.email === email); }
  async porGoogle(googleId: string) { return this.achar((u) => u.googleId === googleId); }
  async inserir(user: User) {
    if (this.achar((u) => u.email === user.email || (!!user.googleId && u.googleId === user.googleId))) return false;
    this.users.set(user.id, { ...user });
    return true;
  }
  async atualizar(user: User) { this.users.set(user.id, { ...user }); }
  async criarSessao(sessao: Sessao) { this.sessoes.set(sessao.id, { ...sessao }); }
  async sessao(id: string) { const s = this.sessoes.get(id); return s && { ...s }; }
  async trocarToken(sessao: Sessao) {
    if (this.sessoes.get(sessao.id)?.token !== sessao.anterior) return false;
    this.sessoes.set(sessao.id, { ...sessao });
    return true;
  }
  async removerSessao(id: string) { this.sessoes.delete(id); }
  async removerSessoesDe(userId: string) { for (const s of this.sessoes.values()) if (s.userId === userId) this.sessoes.delete(s.id); }
  async limparSessoes(agora: number) { for (const s of this.sessoes.values()) if (s.expiraEm <= agora) this.sessoes.delete(s.id); }
}

const CAMPOS_USER = 'id, nome, email, senha_hash AS "senhaHash", google_id AS "googleId"';
const CAMPOS_SESSAO = 'id, user_id AS "userId", token, anterior, trocada_em AS "trocadaEm", expira_em AS "expiraEm"';

export class PostgresContaRepository implements ContaRepository {
  constructor(private readonly pool: Pool) {}

  async migrate() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha_hash TEXT, google_id TEXT UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL, anterior TEXT,
        trocada_em DOUBLE PRECISION NOT NULL, expira_em DOUBLE PRECISION NOT NULL
      );
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);`);
  }

  private async um<T>(sql: string, valor: string) { return (await this.pool.query(sql, [valor])).rows[0] as T | undefined; }
  porId(id: string) { return this.um<User>(`SELECT ${CAMPOS_USER} FROM users WHERE id=$1`, id); }
  porEmail(email: string) { return this.um<User>(`SELECT ${CAMPOS_USER} FROM users WHERE email=$1`, email); }
  porGoogle(googleId: string) { return this.um<User>(`SELECT ${CAMPOS_USER} FROM users WHERE google_id=$1`, googleId); }
  async inserir(u: User) {
    const r = await this.pool.query('INSERT INTO users(id,nome,email,senha_hash,google_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [u.id, u.nome, u.email, u.senhaHash, u.googleId]);
    return r.rowCount === 1;
  }
  async atualizar(u: User) { await this.pool.query('UPDATE users SET nome=$2, senha_hash=$3, google_id=$4 WHERE id=$1', [u.id, u.nome, u.senhaHash, u.googleId]); }
  async criarSessao(s: Sessao) { await this.pool.query('INSERT INTO sessions(id,user_id,token,anterior,trocada_em,expira_em) VALUES($1,$2,$3,$4,$5,$6)', [s.id, s.userId, s.token, s.anterior, s.trocadaEm, s.expiraEm]); }
  sessao(id: string) { return this.um<Sessao>(`SELECT ${CAMPOS_SESSAO} FROM sessions WHERE id=$1`, id); }
  async trocarToken(s: Sessao) {
    const r = await this.pool.query('UPDATE sessions SET token=$2, anterior=$3, trocada_em=$4, expira_em=$5 WHERE id=$1 AND token=$3', [s.id, s.token, s.anterior, s.trocadaEm, s.expiraEm]);
    return r.rowCount === 1;
  }
  async removerSessao(id: string) { await this.pool.query('DELETE FROM sessions WHERE id=$1', [id]); }
  async removerSessoesDe(userId: string) { await this.pool.query('DELETE FROM sessions WHERE user_id=$1', [userId]); }
  async limparSessoes(agora: number) { await this.pool.query('DELETE FROM sessions WHERE expira_em<=$1', [agora]); }
}
