import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryRoomRepository } from '../src/modules/persistence/repository.js'; import { criarSala, RoomService } from '../src/modules/rooms/rooms.js';
const publisher={publish(){},publishRooms(){}};
test('sala registra captura, placar e alterna turno',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('teste');service.connect(room,'branco');assert.equal(service.move(room,'branco',{linha:6,coluna:0},{linha:4,coluna:0}),true);assert.equal(room.turno,'preto');assert.equal(service.move(room,'branco',{linha:6,coluna:1},{linha:5,coluna:1}),false);});
test('gravações da mesma sala não se atropelam e terminam no estado mais novo',async()=>{const salvos:number[]=[];let espera=30;const repo={async loadAll(){return[];},async save(r:any){const n=r.meioLances;await new Promise(x=>setTimeout(x,espera));espera=1;salvos.push(n);},async remove(){},async close(){}};const service=new RoomService(repo,publisher);const room=service.create('fila');room.meioLances=1;service.connect(room,'branco');room.meioLances=2;service.connect(room,'branco');await service.concluirGravacoes();assert.deepEqual(salvos,[0,2]);});
test('salas abandonadas são removidas, partidas em andamento só após um dia',async()=>{const repo=new MemoryRoomRepository();const service=new RoomService(repo,publisher);const [nova,jogada]=['nova','jogada'].map(c=>{const r=service.create(c,c);service.sentar(r,c+'2');service.connect(r,'branco');return r;});service.move(jogada,'branco',{linha:6,coluna:0},{linha:5,coluna:0});for(const r of [nova,jogada])service.disconnect(r,'branco');const h=3600e3;service.limparAbandonadas(Date.now()+h);assert.deepEqual(service.list().map(r=>r.codigo),['JOGADA']);service.limparAbandonadas(Date.now()+25*h);await service.concluirGravacoes();assert.deepEqual(await repo.loadAll(),[]);});
test('um lance sozinho não burla o limite de uma sala em espera',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);for(let i=0;i<5;i++){const r=service.create(undefined,'ana');service.connect(r,'branco');assert.ok(service.move(r,'branco',{linha:6,coluna:0},{linha:5,coluna:0}));}assert.equal(service.list().length,1);});
test('uma conta tem no máximo dez partidas em andamento',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);for(let i=0;i<10;i++){const r=service.create(undefined,'ana');service.sentar(r,'rival'+i);service.move(r,'branco',{linha:6,coluna:0},{linha:5,coluna:0});}assert.throws(()=>service.create(undefined,'ana'),/10 partidas/);assert.equal(service.list().length,10);});
test('vaga de quem sumiu antes do começo é liberada; quem volta logo a mantém',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const r=service.create('vaga','ana');service.connect(r,'branco');service.sentar(r,'bia');service.connect(r,'preto');service.disconnect(r,'preto');const min=60e3;service.limparAbandonadas(Date.now()+min);assert.equal(service.lugarLivre(r),null);service.limparAbandonadas(Date.now()+3*min);assert.equal(service.lugarLivre(r),'preto');});
test('en passant só fica disponível no lance imediatamente seguinte',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('ep');room.tabuleiro=Array.from({length:8},()=>Array(8).fill(null));room.tabuleiro[7][4]={tipo:'rei',cor:'branco',modificadores:[]};room.tabuleiro[0][4]={tipo:'rei',cor:'preto',modificadores:[]};room.tabuleiro[3][4]={tipo:'peao',cor:'branco',modificadores:[]};room.tabuleiro[1][3]={tipo:'peao',cor:'preto',modificadores:[]};room.turno='preto';room.resultado={estado:'em_andamento',vencedor:null};assert.equal(service.move(room,'preto',{linha:1,coluna:3},{linha:3,coluna:3}),true);assert.equal(service.move(room,'branco',{linha:3,coluna:4},{linha:2,coluna:3}),true);assert.equal(room.tabuleiro[3][3],null);assert.equal(room.tabuleiro[2][3]?.cor,'branco');});
test('promoção exige peça válida e substitui o peão',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('promo');room.tabuleiro=Array.from({length:8},()=>Array(8).fill(null));room.tabuleiro[7][4]={tipo:'rei',cor:'branco',modificadores:[]};room.tabuleiro[0][4]={tipo:'rei',cor:'preto',modificadores:[]};room.tabuleiro[1][0]={tipo:'peao',cor:'branco',modificadores:[]};room.resultado={estado:'em_andamento',vencedor:null};assert.equal(service.move(room,'branco',{linha:1,coluna:0},{linha:0,coluna:0}),false);assert.equal(service.move(room,'branco',{linha:1,coluna:0},{linha:0,coluna:0},'cavalo'),true);assert.equal(room.tabuleiro[0][0]?.tipo,'cavalo');});
test('xeque-mate encerra a partida e declara o vencedor',()=>{const board=Array.from({length:8},()=>Array(8).fill(null));board[0][0]={tipo:'rei',cor:'preto',modificadores:[]};board[1][1]={tipo:'rainha',cor:'branco',modificadores:[]};board[2][2]={tipo:'rei',cor:'branco',modificadores:[]};const room=criarSala('mate',{tabuleiro:board,turno:'preto',jogadores:{branco:{mao:[]},preto:{mao:[]}}}as any);assert.deepEqual(room.resultado,{estado:'xeque_mate',vencedor:'branco'});});

test('recusa de carta vem com o motivo',()=>{
  const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('carta');
  room.jogadores.branco.mao=['marcha_lateral','salto_cavaleiro'].map(id=>({id,nome:id,descricao:''})) as any;
  const peao={linha:6,coluna:0},torre={linha:7,coluna:0};
  const recusa=(role:'branco'|'preto',cartaId:any,origem:any)=>{assert.equal(service.card(room,role,{cartaId,origem}),false);return service.motivoRecusaCarta(room,role,{cartaId,origem});};
  assert.match(recusa('preto','salto_cavaleiro',peao),/sua vez/);
  assert.match(recusa('branco','marcha_lateral',torre),/só funciona em peões/);
  assert.match(recusa('branco','reviver_aliado',torre),/não está na sua mão/);
  assert.equal(service.card(room,'branco',{cartaId:'marcha_lateral',origem:peao}),true);
  assert.match(recusa('branco','salto_cavaleiro',torre),/já usou uma carta/);
});

test('carta repetida na mesma peça é recusada sem ser gasta',()=>{
  for(const cartaId of ['marcha_lateral','salto_cavaleiro'] as const){
    const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('repetida');const branco=room.jogadores.branco;
    branco.mao=[cartaId,cartaId].map(id=>({id,nome:id,descricao:''}));
    const origem={linha:6,coluna:0};
    assert.equal(service.card(room,'branco',{cartaId,origem}),true);
    branco.cartaUsadaNesteTurno=false;
    assert.equal(service.card(room,'branco',{cartaId,origem}),false);
    assert.match(service.motivoRecusaCarta(room,'branco',{cartaId,origem}),/já tem esse poder/);
    assert.equal(branco.mao.length,1);
    assert.equal(branco.cartaUsadaNesteTurno,false);
  }
});
