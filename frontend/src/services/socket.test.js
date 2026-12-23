import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { authService } from './auth';
import { socketService } from './socket';

let sockets;

class SocketFalso {
  constructor() { this.enviadas = []; sockets.push(this); queueMicrotask(() => this.onopen()); }
  send(texto) { this.enviadas.push(JSON.parse(texto)); }
  receber(message) { this.onmessage({ data: JSON.stringify(message) }); }
  close(code = 1000) { this.onclose({ code }); }
}

const ultimo = () => sockets.at(-1);
const aguardar = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  sockets = [];
  vi.stubGlobal('WebSocket', SocketFalso);
  vi.stubGlobal('window', { location: { protocol: 'http:', host: 'teste' } });
  vi.spyOn(authService, 'tokenValido').mockResolvedValue('token');
});

afterEach(() => {
  socketService.disconnect();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function conectar() {
  const promessa = socketService.connect();
  await aguardar();
  ultimo().receber({ acao: 'AUTENTICADO' });
  await promessa;
}

it('só fica conectado depois de o servidor aceitar o token', async () => {
  const vistos = [];
  const parar = socketService.onStatus((s) => vistos.push(s));
  const promessa = socketService.connect();
  await aguardar();
  expect(ultimo().enviadas).toEqual([{ acao: 'AUTENTICAR', token: 'token' }]);
  expect(socketService.send('X')).toBe(false);
  ultimo().receber({ acao: 'AUTENTICADO' });
  await promessa;
  expect(vistos).toEqual(['desconectado', 'conectando', 'conectado']);
  parar();
});

it('reconecta sozinho após a queda e avisa quem precisa reentrar na sala', async () => {
  await conectar();
  const vistos = [];
  const parar = socketService.onStatus((s) => vistos.push(s));
  ultimo().close(1006);
  for (let i = 0; i < 8; i++) { await aguardar(15_000); ultimo().close(1006); } // servidor fora por bastante tempo
  await aguardar(15_000);
  ultimo().receber({ acao: 'AUTENTICADO' });
  expect(vistos).toEqual(['conectado', 'desconectado', 'conectado']);
  parar();
});

it('renova o token quando o servidor o recusa', async () => {
  socketService.connect().catch(() => {});
  await aguardar();
  ultimo().receber({ acao: 'ERRO_AUTENTICACAO' });
  await aguardar(15_000);
  expect(authService.tokenValido).toHaveBeenLastCalledWith(true);
  ultimo().receber({ acao: 'AUTENTICADO' });
});

it('não disputa a partida com outra aba nem insiste após sair', async () => {
  await conectar();
  ultimo().close(4001);
  await aguardar(60_000);
  expect(sockets).toHaveLength(1);
  await conectar();
  socketService.disconnect();
  await aguardar(60_000);
  expect(sockets).toHaveLength(2);
});
