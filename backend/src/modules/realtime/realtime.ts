import { WebSocket, type WebSocketServer } from 'ws';
import { casaValida } from '../game/game.js';
import type { CartaId, Casa, Cor, Papel, Sala, TipoPeca } from '../game/types.js';
import type { RoomService, StatePublisher } from '../rooms/rooms.js';

interface Contexto { userId?: string; codigoSala?: string; papel?: Papel; }
type Mensagem = Record<string, unknown>;

const outra = (cor: Cor): Cor => cor === 'branco' ? 'preto' : 'branco';
const casa = (x: unknown): Casa | undefined => {
  const c = x as Casa | undefined;
  return casaValida(c) ? { linha: c.linha, coluna: c.coluna } : undefined;
};

export class RealtimeGateway implements StatePublisher {
  private sockets = new Map<WebSocket, Contexto>();
  private service!: RoomService;

  // `autenticar` devolve o id do usuário do access token ou lança erro.
  constructor(wss: WebSocketServer, private readonly autenticar: (token: string) => string | undefined) {
    wss.on('connection', (ws) => this.connection(ws));
  }

  attach(service: RoomService) { this.service = service; }

  publish(room: Sala) {
    for (const [ws, c] of this.sockets) if (c.codigoSala === room.codigo) this.send(ws, { acao: 'ESTADO_ATUALIZADO', estado: this.clientState(room, c.papel!) });
  }

  publishRooms() { for (const [ws, c] of this.sockets) if (c.userId) this.enviarSalas(ws, c.userId); }

  private connection(ws: WebSocket) {
    const ctx: Contexto = {};
    this.sockets.set(ws, ctx);
    this.send(ws, { acao: 'CONEXAO_ESTABELECIDA' });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { this.soltar(ctx); this.sockets.delete(ws); });
    ws.on('message', (raw) => {
      try {
        const dados: unknown = JSON.parse(raw.toString());
        if (dados && typeof dados === 'object') this.message(ws, ctx, dados as Mensagem);
      } catch (erro) {
        if (!(erro instanceof SyntaxError)) console.error('Erro ao tratar mensagem do socket:', erro);
      }
    });
  }

  private message(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    if (d.acao === 'AUTENTICAR') return this.identificar(ws, ctx, d.token);
    if (!ctx.userId) return this.send(ws, { acao: 'ERRO_AUTENTICACAO' });
    if (d.acao === 'LISTAR_SALAS') return this.enviarSalas(ws, ctx.userId);
    if (d.acao === 'CRIAR_SALA') return this.criar(ws, ctx, d);
    if (d.acao === 'ENTRAR_SALA') return this.entrar(ws, ctx, d);
    if (d.acao === 'SAIR_SALA') {
      this.soltar(ctx, true);
      return this.send(ws, { acao: 'SALA_SAIDA' });
    }

    const room = this.service.get(ctx.codigoSala);
    if (!room || !ctx.papel) return;
    const origem = casa(d.origem);

    if (d.acao === 'PEDIR_MOVIMENTOS_VALIDOS' && origem) {
      this.send(ws, { acao: 'MOVIMENTOS_PERMITIDOS', ...this.service.moves(room, ctx.papel, origem, d.cartaId as CartaId | undefined) });
    } else if (d.acao === 'TENTATIVA_MOVIMENTO') {
      const destino = casa(d.destino);
      if (!origem || !destino) return;
      if (ctx.papel === room.turno && !d.promocao && this.service.requiresPromotion(room, origem, destino)) {
        this.send(ws, { acao: 'PROMOCAO_PENDENTE', origem, destino, opcoes: ['rainha', 'torre', 'bispo', 'cavalo'] });
      } else this.service.move(room, ctx.papel, origem, destino, d.promocao as TipoPeca | undefined);
    } else if (d.acao === 'USAR_CARTA') {
      const dados = { cartaId: d.cartaId as CartaId, origem: origem!, destino: casa(d.destino), indiceRevivido: d.indiceRevivido as number | undefined };
      if (!this.service.card(room, ctx.papel, dados)) this.send(ws, { acao: 'ERRO_CARTA', mensagem: this.service.motivoRecusaCarta(room, ctx.papel, dados) });
    }
  }

  private identificar(ws: WebSocket, ctx: Contexto, token: unknown) {
    let userId: string | undefined;
    try { userId = typeof token === 'string' ? this.autenticar(token) : undefined; } catch { /* token inválido ou expirado */ }
    if (!userId) return this.send(ws, { acao: 'ERRO_AUTENTICACAO' });
    if (ctx.userId && ctx.userId !== userId) this.soltar(ctx);
    ctx.userId = userId;
    this.send(ws, { acao: 'AUTENTICADO' });
    this.enviarSalas(ws, userId);
  }

  private criar(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    let room: Sala;
    try { room = this.service.create(d.codigoSala, ctx.userId); } catch (erro) { return this.send(ws, { acao: 'ERRO_SALA', mensagem: (erro as Error).message }); }
    this.ocupar(ws, ctx, room, 'branco');
  }

  private entrar(ws: WebSocket, ctx: Contexto, d: Mensagem) {
    const room = this.service.get(d.codigoSala);
    if (!room) return this.send(ws, { acao: 'ERRO_SALA', mensagem: 'Sala não encontrada.' });
    const papel = d.forcarEspectador === true ? 'espectador' : this.service.sentar(room, ctx.userId!, d.tokenJogador);
    if (!papel) return this.send(ws, { acao: 'ERRO_SALA', mensagem: `A sala ${room.codigo} já está cheia.` });
    this.ocupar(ws, ctx, room, papel);
  }

  private ocupar(ws: WebSocket, ctx: Contexto, room: Sala, papel: Papel) {
    if (ctx.codigoSala !== room.codigo || ctx.papel !== papel) this.soltar(ctx);
    if (papel !== 'espectador') for (const [outro, c] of this.sockets) if (outro !== ws && c.codigoSala === room.codigo && c.papel === papel) {
      c.codigoSala = c.papel = undefined;
      outro.close(4001, 'Partida aberta em outro lugar');
    }
    ctx.codigoSala = room.codigo;
    ctx.papel = papel;
    this.send(ws, { acao: 'SALA_ATRIBUIDA', sala: { codigo: room.codigo, papel, tokenJogador: papel === 'espectador' ? null : room.jogadores[papel].token } });
    this.service.connect(room, papel);
  }

  private soltar(ctx: Contexto, definitivo = false) {
    const room = this.service.get(ctx.codigoSala);
    const { papel } = ctx;
    ctx.codigoSala = ctx.papel = undefined;
    if (!room || !papel) return;
    if (definitivo) this.service.leave(room, papel); else this.service.disconnect(room, papel);
  }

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
      espectadoresConectados: [...this.sockets.values()].filter((c) => c.codigoSala === s.codigo && c.papel === 'espectador').length,
    };
  }

  private send(ws: WebSocket, message: unknown) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message)); }
}
