import type { IncomingMessage } from 'node:http';
import { WebSocket, type WebSocketServer } from 'ws';
import { casaValida } from '../game/game.js';
import type { CartaId, Casa, Cor, Papel, Sala, TipoPeca } from '../game/types.js';
import type { RoomService, StatePublisher } from '../rooms/rooms.js';

export interface SessaoSocket { userId: string; sessionId: string; expiraEm: number; }
interface Contexto {
  endereco: string;
  sessao?: SessaoSocket;
  sala?: Sala;
  papel?: Papel;
  prazo?: NodeJS.Timeout; // encerra o socket sem login ou com o token vencido
  fila: Promise<void>;
  pendentes: number;
  janela: number;
  mensagens: number;
  vivo: boolean;
}
type Mensagem = Record<string, unknown>;

const PRAZO_LOGIN = 15_000;
const PULSO = 30_000;
const MENSAGENS_POR_SEGUNDO = 100;
const SAIDA_MAXIMA = 1024 * 1024;
const SOCKETS_POR_ENDERECO = 60;
const SESSAO_ENCERRADA = 4003;

const outra = (cor: Cor): Cor => cor === 'branco' ? 'preto' : 'branco';
const casa = (x: unknown): Casa | undefined => {
  const c = x as Casa | undefined;
  return casaValida(c) ? { linha: c.linha, coluna: c.coluna } : undefined;
};

export class RealtimeGateway implements StatePublisher {
  private sockets = new Map<WebSocket, Contexto>();
  private service!: RoomService;
  private readonly pulso: NodeJS.Timeout;

  // `autenticar` devolve a sessão aberta a que o access token pertence, ou nada.
  constructor(wss: WebSocketServer, private readonly autenticar: (token: string) => Promise<SessaoSocket | undefined>, private readonly enderecoDe: (req: IncomingMessage) => string) {
    wss.on('connection', (ws, req) => this.connection(ws, req));
    this.pulso = setInterval(() => {
      for (const [ws, c] of this.sockets) {
        if (!c.vivo) { ws.terminate(); continue; }
        c.vivo = false;
        ws.ping();
      }
    }, PULSO);
    this.pulso.unref();
  }

  attach(service: RoomService) { this.service = service; }
  parar() { clearInterval(this.pulso); }

  desconectar({ sessionId, userId }: { sessionId?: string; userId?: string }) {
    for (const [ws, c] of this.sockets) if (c.sessao && (c.sessao.sessionId === sessionId || c.sessao.userId === userId)) this.encerrar(ws, c);
  }

  publish(room: Sala) { for (const [ws, c] of this.sockets) if (c.sala === room && this.vale(c)) this.enviarEstado(ws, c); }

  publishRooms() { for (const [ws, c] of this.sockets) if (c.sessao) this.enviarSalas(ws, c.sessao.userId); }

  private connection(ws: WebSocket, req: IncomingMessage) {
    ws.on('error', () => ws.terminate());
    const endereco = this.enderecoDe(req);
    let abertos = 0;
    for (const c of this.sockets.values()) if (c.endereco === endereco) abertos++;
    if (abertos >= SOCKETS_POR_ENDERECO) return ws.close(1013, 'Conexões demais');

    const ctx: Contexto = { endereco, fila: Promise.resolve(), pendentes: 0, janela: 0, mensagens: 0, vivo: true };
    this.sockets.set(ws, ctx);
    this.marcarPrazo(ws, ctx, PRAZO_LOGIN);
    this.send(ws, { acao: 'CONEXAO_ESTABELECIDA' });
    ws.on('pong', () => { ctx.vivo = true; });
    ws.on('close', () => { clearTimeout(ctx.prazo); this.sockets.delete(ws); this.soltar(ctx); });
    ws.on('message', (raw) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const agora = Date.now();
      if (agora - ctx.janela >= 1000) { ctx.janela = agora; ctx.mensagens = 0; }
      if (++ctx.mensagens > MENSAGENS_POR_SEGUNDO || ctx.pendentes > MENSAGENS_POR_SEGUNDO) return ws.terminate();
      // Uma de cada vez, em ordem: a autenticação consulta o banco e as seguintes dependem dela.
      ctx.pendentes++;
      ctx.fila = ctx.fila.then(async () => {
        if (!this.sockets.has(ws) || ws.readyState !== WebSocket.OPEN) return;
        const dados: unknown = JSON.parse(raw.toString());
        if (dados && typeof dados === 'object') await this.message(ws, ctx, dados as Mensagem);
      }).catch((erro) => {
        if (!(erro instanceof SyntaxError)) console.error('Erro ao tratar mensagem do socket:', erro);
      }).finally(() => { ctx.pendentes--; });
    });
  }

  private marcarPrazo(ws: WebSocket, ctx: Contexto, ms: number) {
    clearTimeout(ctx.prazo);
    ctx.prazo = setTimeout(() => this.encerrar(ws, ctx), Math.min(ms, 2 ** 31 - 1));
    ctx.prazo.unref();
  }

  private encerrar(ws: WebSocket, ctx: Contexto) {
    this.soltar(ctx);
    ctx.sessao = undefined;
    ws.close(SESSAO_ENCERRADA, 'Sessão encerrada');
  }

  // A sala pode ter sido removida, ou o lugar liberado, enquanto o socket continuava nela.
  private vale({ sala, papel, sessao }: Contexto) {
    return !!sala && !!papel && !!sessao && this.service.get(sala.codigo) === sala && (papel === 'espectador' || sala.jogadores[papel].dono === sessao.userId);
  }

  private async message(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    if (d.acao === 'AUTENTICAR') return this.identificar(ws, ctx, d.token);
    if (!ctx.sessao) return this.send(ws, { acao: 'ERRO_AUTENTICACAO' });
    if (d.acao === 'LISTAR_SALAS') return this.enviarSalas(ws, ctx.sessao.userId);
    if (d.acao === 'CRIAR_SALA') return this.criar(ws, ctx, d);
    if (d.acao === 'ENTRAR_SALA') return this.entrar(ws, ctx, d);
    if (d.acao === 'SAIR_SALA') {
      this.soltar(ctx, true);
      return this.send(ws, { acao: 'SALA_SAIDA' });
    }

    const { sala: room, papel } = ctx;
    if (!room || !papel) return;
    if (!this.vale(ctx)) {
      ctx.sala = ctx.papel = undefined;
      return this.send(ws, { acao: 'ERRO_SALA', mensagem: 'Seu lugar nesta sala foi liberado.' });
    }
    const origem = casa(d.origem);

    if (d.acao === 'PEDIR_MOVIMENTOS_VALIDOS' && origem) {
      this.send(ws, { acao: 'MOVIMENTOS_PERMITIDOS', ...this.service.moves(room, papel, origem, d.cartaId as CartaId | undefined) });
    } else if (d.acao === 'TENTATIVA_MOVIMENTO') {
      const destino = casa(d.destino);
      if (!origem || !destino) return;
      if (papel === room.turno && !d.promocao && this.service.requiresPromotion(room, origem, destino)) {
        this.send(ws, { acao: 'PROMOCAO_PENDENTE', origem, destino, opcoes: ['rainha', 'torre', 'bispo', 'cavalo'] });
      } else this.service.move(room, papel, origem, destino, d.promocao as TipoPeca | undefined);
    } else if (d.acao === 'USAR_CARTA') {
      const dados = { cartaId: d.cartaId as CartaId, origem: origem!, destino: casa(d.destino), indiceRevivido: d.indiceRevivido as number | undefined };
      if (!this.service.card(room, papel, dados)) this.send(ws, { acao: 'ERRO_CARTA', mensagem: this.service.motivoRecusaCarta(room, papel, dados) });
    }
  }

  // Também renova: o cliente reenvia AUTENTICAR com um token novo antes de o atual vencer.
  private async identificar(ws: WebSocket, ctx: Contexto, token: unknown) {
    let sessao: SessaoSocket | undefined;
    try { sessao = typeof token === 'string' ? await this.autenticar(token) : undefined; } catch { /* token inválido ou expirado */ }
    if (!sessao) return this.send(ws, { acao: 'ERRO_AUTENTICACAO' });
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ctx.sessao && ctx.sessao.userId !== sessao.userId) this.soltar(ctx);
    ctx.sessao = sessao;
    this.marcarPrazo(ws, ctx, sessao.expiraEm - Date.now());
    this.send(ws, { acao: 'AUTENTICADO' });
    this.enviarSalas(ws, sessao.userId);
  }

  private criar(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    try { this.ocupar(ws, ctx, this.service.create(d.codigoSala, ctx.sessao!.userId), 'branco'); } catch (erro) { this.recusarSala(ws, erro); }
  }

  private entrar(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    const room = this.service.get(d.codigoSala);
    if (!room) return this.send(ws, { acao: 'ERRO_SALA', mensagem: 'Sala não encontrada.' });
    try {
      const papel = d.forcarEspectador === true ? 'espectador' : this.service.sentar(room, ctx.sessao!.userId);
      if (papel) this.ocupar(ws, ctx, room, papel);
      else this.send(ws, { acao: 'ERRO_SALA', mensagem: `A sala ${room.codigo} já está cheia.` });
    } catch (erro) { this.recusarSala(ws, erro); }
  }

  private recusarSala(ws: WebSocket, erro: unknown) { this.send(ws, { acao: 'ERRO_SALA', mensagem: (erro as Error).message }); }

  private ocupar(ws: WebSocket, ctx: Contexto, room: Sala, papel: Papel) {
    const jaEstava = ctx.sala === room && ctx.papel === papel;
    if (!jaEstava) this.soltar(ctx);
    if (papel !== 'espectador') for (const [outro, c] of this.sockets) if (outro !== ws && c.sala === room && c.papel === papel) {
      c.sala = c.papel = undefined;
      outro.close(4001, 'Partida aberta em outro lugar');
    }
    ctx.sala = room;
    ctx.papel = papel;
    this.send(ws, { acao: 'SALA_ATRIBUIDA', sala: { codigo: room.codigo, papel } });
    if (jaEstava) this.enviarEstado(ws, ctx); // repetir o pedido não incomoda os outros da sala
    else this.service.connect(room, papel);
  }

  private soltar(ctx: Contexto, definitivo = false) {
    const { sala, papel } = ctx, valia = this.vale(ctx);
    ctx.sala = ctx.papel = undefined;
    if (!sala || !papel || !valia) return;
    if (definitivo) this.service.leave(sala, papel); else this.service.disconnect(sala, papel);
  }

  private enviarEstado(ws: WebSocket, c: Contexto) { this.send(ws, { acao: 'ESTADO_ATUALIZADO', estado: this.clientState(c.sala!, c.papel!) }); }

  private enviarSalas(ws: WebSocket, userId: string) {
    const salas = this.service.list().filter((room) => this.service.ativa(room)).map((room) => ({
      codigo: room.codigo,
      minhaCor: this.service.lugarDe(room, userId),
      corLivre: this.service.lugarLivre(room),
      brancoConectado: room.jogadores.branco.conectado,
      pretoConectado: room.jogadores.preto.conectado,
    })).filter((s) => s.minhaCor || s.brancoConectado || s.pretoConectado).sort((a, b) => a.codigo.localeCompare(b.codigo));
    this.send(ws, { acao: 'SALAS_ATIVAS', salas });
  }

  private clientState(s: Sala, papel: Papel) {
    const jogador = (cor: Cor) => ({ conectado: s.jogadores[cor].conectado, maoTamanho: s.jogadores[cor].mao.length, cemiterioTamanho: s.jogadores[cor].cemiterio.length });
    const mao = papel === 'espectador' ? [] : s.jogadores[papel].mao;
    return {
      codigoSala: s.codigo, papel, tabuleiro: s.tabuleiro, turno: s.turno, placar: s.placar, resultado: s.resultado,
      reiEmXeque: s.resultado.estado === 'xeque', maoAtual: mao, maoAtualTamanho: mao.length,
      maoAdversarioTamanho: papel === 'espectador' ? 0 : s.jogadores[outra(papel)].mao.length,
      jogadores: { branco: jogador('branco'), preto: jogador('preto') },
      espectadoresConectados: [...this.sockets.values()].filter((c) => c.sala === s && c.papel === 'espectador').length,
    };
  }

  // Quem não lê o que recebe é desligado: a fila de saída fica na memória de todos.
  private send(ws: WebSocket, message: unknown) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > SAIDA_MAXIMA) return ws.terminate();
    ws.send(JSON.stringify(message));
  }
}
