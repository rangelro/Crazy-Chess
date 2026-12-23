import { authService, restante } from './auth';

const ESPERA_MAXIMA = 15_000;
const SESSAO_ENCERRADA = 4003; // token vencido, ou a pessoa saiu da conta em outra aba
const SUBSTITUIDO = 4001; // a mesma partida foi aberta em outra aba ou aparelho

let ws = null;
let conexao = null; // promessa da conexão em andamento ou já autenticada
let desejada = false;
let tentativas = 0;
let timer = null;
let renovacao = null;
let status = 'desconectado';
let recusado = false;
const mensagens = new Set();
const estados = new Set();

function mudarStatus(novo) {
  if (novo === status) return;
  status = novo;
  estados.forEach((callback) => callback(novo));
}

function url() {
  if (import.meta.env?.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}/ws`;
}

// O servidor encerra o socket quando o token vence: manda um novo antes, sem interromper a partida.
function agendarRenovacao(socket, token) {
  clearTimeout(renovacao);
  const vida = restante(token);
  renovacao = setTimeout(async () => {
    try {
      const novo = await authService.tokenValido(true);
      if (ws !== socket) return;
      socket.send(JSON.stringify({ acao: 'AUTENTICAR', token: novo }));
      agendarRenovacao(socket, novo);
    } catch { /* se não der, o servidor fecha e a reconexão tenta de novo */ }
  }, Math.max(1000, vida - Math.min(120_000, vida / 3)));
}

function abrir(token) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url());
    ws = socket;

    socket.onopen = () => {
      socket.send(JSON.stringify({ acao: 'AUTENTICAR', token }));
      agendarRenovacao(socket, token);
    };

    socket.onmessage = (event) => {
      let recebida;
      try { recebida = JSON.parse(event.data); } catch { return; }
      const message = { ...recebida, action: recebida.acao };
      if (message.action === 'AUTENTICADO') {
        recusado = false;
        tentativas = 0;
        resolve();
        mudarStatus('conectado');
      } else if (message.action === 'ERRO_AUTENTICACAO') {
        recusado = true; // a próxima tentativa renova o token
        socket.close();
      }
      mensagens.forEach((callback) => callback(message));
    };

    socket.onclose = ({ code }) => {
      reject(new Error('Conexão encerrada.'));
      if (ws !== socket) return;
      ws = null;
      conexao = null;
      clearTimeout(renovacao);
      if (code === SESSAO_ENCERRADA) recusado = true;
      if (code === SUBSTITUIDO) {
        desejada = false;
        mudarStatus('substituido');
      } else {
        mudarStatus('desconectado');
        reagendar();
      }
    };
  });
}

function reagendar() {
  if (!desejada || timer) return;
  const espera = Math.min(ESPERA_MAXIMA, 500 * 2 ** tentativas++);
  timer = setTimeout(() => {
    timer = null;
    if (desejada) socketService.connect().catch(() => {});
  }, espera);
}

export const socketService = {
  // Resolve com o socket autenticado. Depois da primeira chamada, reconecta sozinho até disconnect().
  connect: () => {
    desejada = true;
    if (!conexao && tentativas === 0) mudarStatus('conectando');
    conexao ??= authService.tokenValido(recusado).then((token) => {
      if (!desejada) throw new Error('Conexão cancelada.');
      return abrir(token);
    }).catch((error) => {
      if (!ws) conexao = null;
      if (error.status === 401) desejada = false; // sessão encerrada: a tela de login assume
      else if (!ws) {
        mudarStatus('desconectado');
        reagendar();
      }
      throw error;
    });
    return conexao;
  },

  request: async (acao, data = {}, matcher = () => true, timeout = 8000) => {
    let prazo;
    const limite = new Promise((_, reject) => { prazo = setTimeout(() => reject(new Error('Tempo de resposta excedido.')), timeout); });
    let unsubscribe = () => {};
    try {
      await Promise.race([socketService.connect(), limite]);
      const resposta = new Promise((resolve) => {
        unsubscribe = socketService.onMessage((message) => { if (matcher(message)) resolve(message); });
      });
      socketService.send(acao, data);
      return await Promise.race([resposta, limite]);
    } finally {
      clearTimeout(prazo);
      unsubscribe();
    }
  },

  // Devolve false se não há conexão, para a tela poder avisar.
  send: (acao, data = {}) => {
    if (status !== 'conectado' || !ws) return false;
    ws.send(JSON.stringify({ acao, ...data }));
    return true;
  },

  onMessage: (callback) => {
    mensagens.add(callback);
    return () => mensagens.delete(callback);
  },

  // Chama na hora com o estado atual e a cada mudança.
  onStatus: (callback) => {
    estados.add(callback);
    callback(status);
    return () => estados.delete(callback);
  },

  disconnect: () => {
    desejada = false;
    clearTimeout(timer);
    clearTimeout(renovacao);
    timer = null;
    tentativas = 0;
    const socket = ws;
    ws = null;
    conexao = null;
    socket?.close();
    mudarStatus('desconectado');
  },
};
