import test from 'node:test'; import assert from 'node:assert/strict';
import { RoomService } from '../src/modules/rooms/rooms.js'; import { criarSala } from '../src/modules/rooms/rooms.js';
import { aplicarNoTabuleiro, movimentosLegais, oposta } from '../src/modules/game/game.js';
import { MemoryRoomRepository } from '../src/modules/persistence/repository.js';
const T:any={p:'peao',n:'cavalo',b:'bispo',r:'torre',q:'rainha',k:'rei'};
export function fen(f:string){const [b,t,c,e]=f.split(' ');const tab=b.split('/').map(r=>[...r].flatMap((x):any[]=>/\d/.test(x)?Array(+x).fill(null):[{tipo:T[x.toLowerCase()],cor:x===x.toLowerCase()?'preto':'branco',modificadores:[]}]));
 return {tabuleiro:tab,turno:t==='w'?'branco':'preto',direitosRoque:{branco:{curto:c.includes('K'),longo:c.includes('Q')},preto:{curto:c.includes('k'),longo:c.includes('q')}},enPassant:e==='-'?null:{linha:8-+e[1],coluna:e.charCodeAt(0)-97}} as any;}
// usa o próprio RoomService.move para atualizar direitos/en passant
const svc=new RoomService(new MemoryRoomRepository(),{publish(){},publishRooms(){}}) as any; svc.changed=()=>{}; svc.registrar=()=>{};
function perft(s:any,d:number):number{if(!d)return 1;let n=0;for(let l=0;l<8;l++)for(let c=0;c<8;c++){const p=s.tabuleiro[l][c];if(p?.cor!==s.turno)continue;for(const m of movimentosLegais({linha:l,coluna:c},s.turno,s.tabuleiro,s)){const promos=p.tipo==='peao'&&(m.linha===0||m.linha===7)?['rainha','torre','bispo','cavalo']:[undefined];if(d===1){n+=promos.length;continue;}for(const pr of promos){const q={...s,direitosRoque:structuredClone(s.direitosRoque),jogadores:{branco:{cemiterio:[]},preto:{cemiterio:[]}},placar:{branco:0,preto:0},resultado:{estado:'em_andamento'}};assert.ok(svc.move(q,s.turno,{linha:l,coluna:c},m,pr));n+=perft(q,d-1);}}}return n;}
for(const [nome,f,ns] of [
 ['inicial','rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -',[20,400,8902]],
 ['kiwipete','r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -',[48,2039,97862]],
 ['pos3','8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -',[14,191,2812]],
 ['pos4','r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq -',[6,264,9467]],
 ['pos5','rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -',[44,1486]],
 ['pos6','r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - -',[46,2079]]] as any)
 test('perft '+nome,()=>assert.deepEqual(ns.map((_:any,i:number)=>perft(fen(f),i+1)),ns));
