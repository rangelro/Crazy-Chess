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

it('manda um token novo antes de o atual vencer, sem cair', async () => {
  const token = (s) => `x.${btoa(JSON.stringify({ exp: Date.now() / 1000 + s }))}.x`;
  authService.tokenValido.mockResolvedValueOnce(token(900));
  await conectar();
  const novo = token(1800);
  authService.tokenValido.mockResolvedValueOnce(novo);
  await aguardar(779_000);
  expect(ultimo().enviadas).toHaveLength(1);
  await aguardar(2_000);
  expect(ultimo().enviadas.at(-1)).toEqual({ acao: 'AUTENTICAR', token: novo });
  expect(sockets).toHaveLength(1);
});

it('sessão encerrada pelo servidor renova o token antes de voltar', async () => {
  await conectar();
  ultimo().close(4003);
  await aguardar(1_000);
  expect(authService.tokenValido).toHaveBeenLastCalledWith(true);
  ultimo().receber({ acao: 'AUTENTICADO' });
});
