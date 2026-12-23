import test from 'node:test'; import assert from 'node:assert/strict';
import { MemoryRoomRepository } from '../src/modules/persistence/repository.js'; import { criarSala, RoomService } from '../src/modules/rooms/rooms.js';
const publisher={publish(){},publishRooms(){}};
test('sala registra captura, placar e alterna turno',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('teste');service.connect(room,'branco');assert.equal(service.move(room,'branco',{linha:6,coluna:0},{linha:4,coluna:0}),true);assert.equal(room.turno,'preto');assert.equal(service.move(room,'branco',{linha:6,coluna:1},{linha:5,coluna:1}),false);});
test('reconexão pelo token preserva o papel do jogador',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('token');service.connect(room,'branco');assert.equal(service.role(room,room.jogadores.branco.token),'branco');assert.equal(service.role(room,'',true),'espectador');});
test('en passant só fica disponível no lance imediatamente seguinte',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('ep');room.tabuleiro=Array.from({length:8},()=>Array(8).fill(null));room.tabuleiro[7][4]={tipo:'rei',cor:'branco',modificadores:[]};room.tabuleiro[0][4]={tipo:'rei',cor:'preto',modificadores:[]};room.tabuleiro[3][4]={tipo:'peao',cor:'branco',modificadores:[]};room.tabuleiro[1][3]={tipo:'peao',cor:'preto',modificadores:[]};room.turno='preto';room.resultado={estado:'em_andamento',vencedor:null};assert.equal(service.move(room,'preto',{linha:1,coluna:3},{linha:3,coluna:3}),true);assert.equal(service.move(room,'branco',{linha:3,coluna:4},{linha:2,coluna:3}),true);assert.equal(room.tabuleiro[3][3],null);assert.equal(room.tabuleiro[2][3]?.cor,'branco');});
test('promoção exige peça válida e substitui o peão',()=>{const service=new RoomService(new MemoryRoomRepository(),publisher);const room=service.create('promo');room.tabuleiro=Array.from({length:8},()=>Array(8).fill(null));room.tabuleiro[7][4]={tipo:'rei',cor:'branco',modificadores:[]};room.tabuleiro[0][4]={tipo:'rei',cor:'preto',modificadores:[]};room.tabuleiro[1][0]={tipo:'peao',cor:'branco',modificadores:[]};room.resultado={estado:'em_andamento',vencedor:null};assert.equal(service.move(room,'branco',{linha:1,coluna:0},{linha:0,coluna:0}),false);assert.equal(service.move(room,'branco',{linha:1,coluna:0},{linha:0,coluna:0},'cavalo'),true);assert.equal(room.tabuleiro[0][0]?.tipo,'cavalo');});
test('xeque-mate encerra a partida e declara o vencedor',()=>{const board=Array.from({length:8},()=>Array(8).fill(null));board[0][0]={tipo:'rei',cor:'preto',modificadores:[]};board[1][1]={tipo:'rainha',cor:'branco',modificadores:[]};board[2][2]={tipo:'rei',cor:'branco',modificadores:[]};const room=criarSala('mate',{tabuleiro:board,turno:'preto',jogadores:{branco:{mao:[],baralho:[]},preto:{mao:[],baralho:[]}}}as any);assert.deepEqual(room.resultado,{estado:'xeque_mate',vencedor:'branco'});});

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
