import { randomBytes } from 'node:crypto';
import { aplicarCarta, maoInicial, movimentosRevive, restaurarMao } from '../cards/cards.js';
import { aplicarNoTabuleiro, casaValida, ehEnPassant, estaEmXeque, iniciarTabuleiro, movimentosLegais, oposta, ultimaFileira, VALORES_PECAS } from '../game/game.js';
import type { CartaId, Casa, Cor, Jogador, Papel, Peca, Sala, TipoPeca } from '../game/types.js'; import type { RoomRepository } from '../persistence/repository.js';
export interface StatePublisher { publish(room:Sala):void;publishRooms():void; }
const token=()=>randomBytes(12).toString('hex');export const normalizarCodigo=(s:unknown)=>typeof s==='string'?s.trim().toUpperCase():'';const copyPeca=(p:Peca)=>({...p,modificadores:[...p.modificadores]});const ctx=(s:Sala)=>({direitosRoque:s.direitosRoque,enPassant:s.enPassant});
function jogador(data:Partial<Jogador>={}):Jogador{return{token:data.token||token(),dono:data.dono,mao:data.mao?restaurarMao(data.mao):maoInicial(),cemiterio:(data.cemiterio??[]).map(copyPeca),cartaUsadaNesteTurno:!!data.cartaUsadaNesteTurno,conectado:false};}
type DadosCarta={cartaId:CartaId;origem:Casa;destino?:Casa;indiceRevivido?:number};
const casas:Casa[]=Array.from({length:64},(_,i)=>({linha:i>>3,coluna:i%8}));
// Só diferencia a posição quando alguém pode mesmo capturar en passant (regra da repetição).
const enPassantPossivel=(s:Sala)=>s.enPassant&&casas.some(o=>{const p=s.tabuleiro[o.linha][o.coluna];return p?.cor===s.turno&&ehEnPassant(p,o,s.enPassant!,s.tabuleiro,s.enPassant)&&movimentosLegais(o,s.turno,s.tabuleiro,ctx(s)).some(d=>d.linha===s.enPassant!.linha&&d.coluna===s.enPassant!.coluna);})?s.enPassant:null;
function chave(s:Sala){return JSON.stringify({t:s.turno,b:s.tabuleiro.map(r=>r.map(p=>p&&[p.tipo,p.cor,p.modificadores])),r:s.direitosRoque,e:enPassantPossivel(s),maos:{b:s.jogadores.branco.mao.map(x=>x.id),p:s.jogadores.preto.mao.map(x=>x.id)}});}
function materialInsuficiente(s:Sala){if(s.jogadores.branco.mao.length||s.jogadores.preto.mao.length)return false;const extras:{p:Peca;l:number;c:number}[]=[];for(let l=0;l<8;l++)for(let c=0;c<8;c++){const p=s.tabuleiro[l][c];if(p&&p.tipo!=='rei')extras.push({p,l,c});}if(!extras.length)return true;if(extras.length===1&&['bispo','cavalo'].includes(extras[0].p.tipo))return true;return extras.length>0&&extras.every(x=>x.p.tipo==='bispo')&&extras.every(x=>(x.l+x.c)%2===(extras[0].l+extras[0].c)%2);}
function possuiLance(s:Sala,cor:Cor){for(let l=0;l<8;l++)for(let c=0;c<8;c++)if(movimentosLegais({linha:l,coluna:c},cor,s.tabuleiro,ctx(s)).length)return true;return false;}
function cartaLegal(s:Sala,cor:Cor,dados:DadosCarta){const copia=structuredClone(s);return aplicarCarta(copia,cor,dados)&&!estaEmXeque(cor,copia.tabuleiro)?copia:null;}
// Sem lance no tabuleiro, uma carta ainda pode criar um: nesse caso não é mate nem afogamento.
function cartaDaLance(s:Sala){const j=s.jogadores[s.turno];if(j.cartaUsadaNesteTurno)return false;return j.mao.some(({id:cartaId})=>casas.some(origem=>{const opcoes:DadosCarta[]=cartaId==='reviver_aliado'?movimentosRevive(s,origem).flatMap(destino=>j.cemiterio.map((_,indiceRevivido)=>({cartaId,origem,destino,indiceRevivido}))):[{cartaId,origem}];return opcoes.some(d=>{const copia=cartaLegal(s,s.turno,d);return !!copia&&possuiLance(copia,s.turno);});}));}
function atualizarResultado(s:Sala){if(s.resultado.estado!=='em_andamento'&&s.resultado.estado!=='xeque')return;const legal=possuiLance(s,s.turno)||cartaDaLance(s),check=estaEmXeque(s.turno,s.tabuleiro);if(!legal){s.resultado=check?{estado:'xeque_mate',vencedor:oposta(s.turno)}:{estado:'afogamento',vencedor:null};return;}const n=s.historicoPosicoes[chave(s)]??0;if(s.meioLances>=150)s.resultado={estado:'empate_75_lances',vencedor:null};else if(n>=5||n>=3)s.resultado={estado:'empate_repeticao',vencedor:null};else if(s.meioLances>=100)s.resultado={estado:'empate_50_lances',vencedor:null};else if(materialInsuficiente(s))s.resultado={estado:'empate_material_insuficiente',vencedor:null};else s.resultado={estado:check?'xeque':'em_andamento',vencedor:null};}
export function criarSala(codigo:string,saved?:Partial<Sala>):Sala{const s:Sala={codigo:normalizarCodigo(codigo),tabuleiro:saved?.tabuleiro??iniciarTabuleiro(),jogadores:{branco:jogador(saved?.jogadores?.branco),preto:jogador(saved?.jogadores?.preto)},turno:saved?.turno??'branco',placar:{branco:saved?.placar?.branco??0,preto:saved?.placar?.preto??0},direitosRoque:saved?.direitosRoque??{branco:{curto:true,longo:true},preto:{curto:true,longo:true}},enPassant:saved?.enPassant??null,meioLances:saved?.meioLances??0,historicoPosicoes:saved?.historicoPosicoes??{},resultado:saved?.resultado??{estado:'em_andamento',vencedor:null}};s.historicoPosicoes[chave(s)]??=1;atualizarResultado(s);return s;}
const CODIGO=/^[A-Z0-9-]{1,12}$/;const HORA=60*60*1000;const cores:Cor[]=['branco','preto'];
export class RoomService {
  private rooms = new Map<string, Sala>();
  private vaziasDesde = new Map<string, number>();
  private gravacoes = new Map<string, Promise<void>>();
  private pendentes = new Set<string>();

  constructor(private repo: RoomRepository, private publisher: StatePublisher) {}

  async load() {
    for (const state of await this.repo.loadAll()) {
      try {
        const room = criarSala(state.codigo, state);
        this.rooms.set(room.codigo, room);
        this.vaziasDesde.set(room.codigo, Date.now());
      } catch (erro) { console.error(`Sala ${state?.codigo} ignorada:`, erro); }
    }
  }

  get(code: unknown) { return this.rooms.get(normalizarCodigo(code)); }
  list() { return [...this.rooms.values()]; }

  create(requested?: unknown, dono?: string) {
    let code = normalizarCodigo(requested);
    if (code && !CODIGO.test(code)) throw new Error('Use um código de até 12 letras, números ou hífens.');
    if (!code) do { code = randomBytes(3).toString('hex').toUpperCase(); } while (this.rooms.has(code));
    if (this.rooms.has(code)) throw new Error('Já existe uma sala com esse código.');
    // Cada pessoa mantém no máximo uma sala à espera de adversário.
    if (dono) for (const r of this.list()) if (r.jogadores.branco.dono === dono && !r.jogadores.preto.dono && !this.iniciada(r)) this.remover(r);
    const room = criarSala(code);
    room.jogadores.branco.dono = dono;
    this.rooms.set(code, room);
    this.changed(room);
    return room;
  }

  // O lugar é de quem o ocupou, mesmo desconectado: a conta o reconhece e o token vale se as contas se perderem num reinício.
  lugarDe(room: Sala, userId?: string, token?: unknown): Cor | null {
    return cores.find((c) => !!userId && room.jogadores[c].dono === userId)
      ?? cores.find((c) => typeof token === 'string' && token === room.jogadores[c].token) ?? null;
  }

  lugarLivre(room: Sala): Cor | null { return cores.find((c) => !room.jogadores[c].dono) ?? null; }

  sentar(room: Sala, userId: string, tokenRecebido?: unknown): Cor | null {
    const conhecido = this.lugarDe(room, userId, tokenRecebido);
    const cor = conhecido ?? this.lugarLivre(room);
    if (!cor) return null;
    if (!conhecido) room.jogadores[cor].token = token();
    room.jogadores[cor].dono = userId;
    return cor;
  }

  connect(room: Sala, role: Papel) {
    if (role !== 'espectador') { room.jogadores[role].conectado = true; this.vaziasDesde.delete(room.codigo); }
    this.changed(room);
  }

  disconnect(room: Sala, role: Papel) {
    if (role === 'espectador' || !this.rooms.has(room.codigo)) return;
    room.jogadores[role].conectado = false;
    if (cores.every((c) => !room.jogadores[c].conectado)) this.vaziasDesde.set(room.codigo, Date.now());
    this.changed(room);
  }

  // Saída pelo botão: antes do primeiro lance o lugar volta a ficar livre; depois, continua reservado.
  leave(room: Sala, role: Papel) {
    if (role === 'espectador') return;
    if (!this.iniciada(room)) {
      room.jogadores[role].dono = undefined;
      room.jogadores[role].token = token();
      if (cores.every((c) => !room.jogadores[c].dono)) { this.remover(room); this.publisher.publishRooms(); return; }
    }
    this.disconnect(room, role);
  }

  limparAbandonadas(agora = Date.now()) {
    let removeu = false;
    for (const [codigo, desde] of this.vaziasDesde) {
      const room = this.rooms.get(codigo);
      if (!room) { this.vaziasDesde.delete(codigo); continue; }
      const prazo = this.ativa(room) && this.iniciada(room) ? 24 * HORA : HORA / 6;
      if (agora - desde > prazo) { this.remover(room); removeu = true; }
    }
    if (removeu) this.publisher.publishRooms();
  }

  async concluirGravacoes() { await Promise.all(this.gravacoes.values()); }

  private iniciada(room: Sala) { return Object.keys(room.historicoPosicoes).length > 1; }

  private remover(room: Sala) {
    this.rooms.delete(room.codigo);
    this.vaziasDesde.delete(room.codigo);
    this.gravar(room);
  }

  // Uma gravação por sala de cada vez, sempre com o estado mais novo: em paralelo, a antiga podia terminar por último.
  private gravar(room: Sala) {
    const { codigo } = room;
    this.pendentes.add(codigo);
    if (this.gravacoes.has(codigo)) return;
    const executar = async () => {
      while (this.pendentes.delete(codigo)) {
        const atual = this.rooms.get(codigo);
        try { await (atual ? this.repo.save(atual) : this.repo.remove(codigo)); } catch (erro) { console.error(`Falha ao gravar a sala ${codigo}:`, erro); }
      }
      this.gravacoes.delete(codigo);
    };
    this.gravacoes.set(codigo, executar());
  }

moves(room:Sala,role:Papel,origem:Casa,cartaId?:CartaId){if(!this.ativa(room)||role==='espectador'||role!==room.turno)return{movimentos:[],opcoesReviviveis:[]};const p=casaValida(origem)?room.tabuleiro[origem.linha][origem.coluna]:null;if(!p||p.cor!==room.turno)return{movimentos:[],opcoesReviviveis:[]};if(cartaId==='reviver_aliado')return{movimentos:movimentosRevive(room,origem).filter(destino=>room.jogadores[role].cemiterio.some((_,indiceRevivido)=>cartaLegal(room,role,{cartaId,origem,destino,indiceRevivido}))),opcoesReviviveis:room.jogadores[role].cemiterio.map((p,i)=>({indice:i,tipo:p.tipo,cor:p.cor}))};return{movimentos:movimentosLegais(origem,role,room.tabuleiro,ctx(room)),opcoesReviviveis:[]};}
requiresPromotion(room:Sala,origem:Casa,destino:Casa){const p=casaValida(origem)&&casaValida(destino)?room.tabuleiro[origem.linha][origem.coluna]:null;return p?.tipo==='peao'&&destino.linha===ultimaFileira(p.cor);}move(room:Sala,role:Papel,origem:Casa,destino:Casa,promocao?:TipoPeca){if(!this.ativa(room)||role==='espectador'||role!==room.turno||!movimentosLegais(origem,role,room.tabuleiro,ctx(room)).some(x=>x.linha===destino.linha&&x.coluna===destino.coluna))return false;const p=room.tabuleiro[origem.linha][origem.coluna]!;const promove=this.requiresPromotion(room,origem,destino);if(promove&&!['rainha','torre','bispo','cavalo'].includes(promocao??''))return false;const normal=room.tabuleiro[destino.linha][destino.coluna],ep=ehEnPassant(p,origem,destino,room.tabuleiro,room.enPassant)?room.tabuleiro[origem.linha][destino.coluna]:null,hit=normal??ep;if(hit){room.placar[p.cor]+=VALORES_PECAS[hit.tipo];room.jogadores[hit.cor].cemiterio.push(copyPeca(hit));}room.tabuleiro=aplicarNoTabuleiro(room.tabuleiro,origem,destino,ctx(room));const moved=room.tabuleiro[destino.linha][destino.coluna]!;if(promove)moved.tipo=promocao!;moved.modificadores=moved.modificadores.filter(x=>x!=='marcha_lateral'&&x!=='salto_cavaleiro');this.direitos(room,p,origem,destino,hit);room.enPassant=p.tipo==='peao'&&destino.coluna===origem.coluna&&Math.abs(destino.linha-origem.linha)===2?{linha:(origem.linha+destino.linha)/2,coluna:origem.coluna}:null;room.meioLances=p.tipo==='peao'||!!hit?0:room.meioLances+1;room.turno=oposta(room.turno);room.jogadores[room.turno].cartaUsadaNesteTurno=false;this.registrar(room);this.changed(room);return true;}
card(room:Sala,role:Papel,data:DadosCarta){if(!this.ativa(room)||role==='espectador'||!cartaLegal(room,role,data))return false;const ok=aplicarCarta(room,role,data);if(ok){this.registrar(room);this.changed(room);}return ok;}
// Explica uma recusa de card(); vale só logo após ela, enquanto a sala não mudou.
motivoRecusaCarta(room:Sala,role:Papel,data:DadosCarta):string{
  if(role==='espectador')return 'Espectadores não usam cartas.';
  if(!this.ativa(room))return 'A partida já terminou.';
  if(role!==room.turno)return 'Espere a sua vez para usar uma carta.';
  const j=room.jogadores[role],p=casaValida(data.origem)?room.tabuleiro[data.origem.linha][data.origem.coluna]:null;
  if(j.cartaUsadaNesteTurno)return 'Você já usou uma carta neste turno.';
  if(!j.mao.some(c=>c.id===data.cartaId))return 'Essa carta não está na sua mão.';
  if(p?.cor!==role)return 'Escolha uma peça sua para receber a carta.';
  if(p.modificadores.some(m=>m===data.cartaId))return 'Essa peça já tem esse poder. Mova-a antes de usar a carta de novo.';
  if(data.cartaId==='marcha_lateral'&&p.tipo!=='peao')return 'A Marcha Lateral só funciona em peões.';
  if(data.cartaId==='reviver_aliado'&&p.tipo!=='bispo')return 'Só um bispo pode reviver uma peça.';
  if(data.cartaId==='reviver_aliado'&&data.destino?.linha===ultimaFileira(role)&&j.cemiterio[data.indiceRevivido??j.cemiterio.length-1]?.tipo==='peao')return 'Um peão não pode voltar na última fileira.';
  return estaEmXeque(role,room.tabuleiro)?'Seu rei está em xeque, e essa carta não o protege.':'Essa carta não pode ser usada aí.';
}
ativa(s:Sala){return s.resultado.estado==='em_andamento'||s.resultado.estado==='xeque';}private direitos(s:Sala,p:Peca,o:Casa,d:Casa,hit:Peca|null){const home=p.cor==='branco'?7:0;if(p.tipo==='rei')s.direitosRoque[p.cor]={curto:false,longo:false};if(p.tipo==='torre'&&o.linha===home){if(o.coluna===0)s.direitosRoque[p.cor].longo=false;if(o.coluna===7)s.direitosRoque[p.cor].curto=false;}if(hit?.tipo==='torre'){const h=hit.cor==='branco'?7:0;if(d.linha===h&&d.coluna===0)s.direitosRoque[hit.cor].longo=false;if(d.linha===h&&d.coluna===7)s.direitosRoque[hit.cor].curto=false;}}private registrar(s:Sala){const k=chave(s);s.historicoPosicoes[k]=(s.historicoPosicoes[k]??0)+1;atualizarResultado(s);}private changed(room:Sala){this.gravar(room);this.publisher.publish(room);this.publisher.publishRooms();}}
