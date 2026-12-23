import type { IncomingMessage } from 'node:http';
import { ErroAuth } from './erro.js';

// Endereço do cliente. Só acredita em X-Forwarded-For quando se sabe quantos proxies próprios há na frente;
// do contrário, qualquer um forjaria o cabeçalho para escapar dos limites.
export function enderecoDe(req: IncomingMessage, proxies: number): string {
  const encaminhados = proxies ? String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean) : [];
  const ip = (encaminhados.at(-proxies) ?? req.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip; // um cliente IPv6 costuma ter um /64 inteiro
}

// Conta eventos por chave numa janela de tempo.
// ponytail: contagem em memória, por processo; com várias instâncias, mover para o Postgres ou Redis.
export class Limitador {
  private contagens = new Map<string, { total: number; ate: number }>();

  constructor(private readonly maximo: number, private readonly janelaMs: number, private readonly maximoChaves = 20_000) {}

  /** Registra uma tentativa; recusa com 429 se a chave passou do limite. */
  consumir(chave: string, agora = Date.now()) {
    let c = this.contagens.get(chave);
    if (!c || c.ate <= agora) {
      this.contagens.delete(chave);
      if (this.contagens.size >= this.maximoChaves) this.podar(agora);
      this.contagens.set(chave, c = { total: 0, ate: agora + this.janelaMs });
    }
    if (c.total >= this.maximo) throw new MuitasTentativas(Math.ceil((c.ate - agora) / 1000));
    c.total++;
  }

  liberar(chave: string) { this.contagens.delete(chave); }

  private podar(agora: number) {
    for (const [k, c] of this.contagens) if (c.ate <= agora) this.contagens.delete(k);
    for (const k of this.contagens.keys()) { if (this.contagens.size < this.maximoChaves) break; this.contagens.delete(k); }
  }
}

export class MuitasTentativas extends ErroAuth {
  constructor(readonly segundos: number) {
    const espera = segundos > 90 ? `${Math.ceil(segundos / 60)} minutos` : `${segundos} segundos`;
    super(429, `Muitas tentativas. Tente de novo em ${espera}.`);
  }
}

// O bcrypt usa as mesmas threads que leem arquivos: com poucas contas por vez, a página continua rápida para os outros.
export class FilaDeHash {
  private ativos = 0;
  private espera: (() => void)[] = [];

  constructor(private readonly simultaneos = 2, private readonly maximoEspera = 20) {}

  async executar<T>(tarefa: () => Promise<T>): Promise<T> {
    if (this.ativos >= this.simultaneos) {
      if (this.espera.length >= this.maximoEspera) throw new ErroAuth(503, 'Muita gente entrando agora. Tente de novo em instantes.');
      await new Promise<void>((liberar) => this.espera.push(liberar)); // quem termina passa a vaga adiante
    } else this.ativos++;
    try { return await tarefa(); } finally {
      const proximo = this.espera.shift();
      if (proximo) proximo(); else this.ativos--;
    }
  }
}
