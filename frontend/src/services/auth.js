let accessToken = null;
let refreshEmCurso = null; // o refresh token é de uso único: chamadas simultâneas compartilham a mesma requisição
let aoPerderSessao = () => {};

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(path, {
      ...options,
      credentials: 'include',
      headers: { 'content-type': 'application/json', ...options.headers },
    });
  } catch {
    throw new Error('Sem conexão com o servidor. Tente novamente em instantes.');
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok || (response.status !== 204 && !data)) {
    const mensagem = data?.erro || 'O servidor não respondeu como esperado. Tente novamente em instantes.';
    throw Object.assign(new Error(mensagem), { status: response.status, codigo: data?.codigo });
  }
  if (data?.accessToken) accessToken = data.accessToken;
  return data;
}

const post = (rota, dados) => request(`/api/auth/${rota}`, { method: 'POST', ...(dados ? { body: JSON.stringify(dados) } : {}) });

// Milissegundos até o token vencer; 0 se não der para ler.
export function restante(token) {
  try {
    const { exp } = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    return Math.max(0, exp * 1000 - Date.now());
  } catch {
    return 0;
  }
}

export const authService = {
  config: () => request('/api/auth/config'),
  register: (nome, email, senha) => post('register', { nome, email, senha }),
  login: (email, senha) => post('login', { email, senha }),
  loginGoogle: (credential, opcoes = {}) => post('google', { credential, ...opcoes }), // opcoes: { senha } ou { assumir: true }
  refresh: () => (refreshEmCurso ??= post('refresh').finally(() => { refreshEmCurso = null; })),
  logout: async () => { await post('logout'); accessToken = null; },
  token: () => accessToken,

  // Token pronto para uso; renova se faltar, estiver vencendo ou o servidor o tiver recusado.
  tokenValido: async (forcar = false) => {
    if (!forcar && accessToken && restante(accessToken) > 30_000) return accessToken;
    try {
      return (await authService.refresh()).accessToken;
    } catch (error) {
      if (error.status === 401) {
        accessToken = null;
        aoPerderSessao();
      }
      throw error;
    }
  },
  onSessaoPerdida: (callback) => { aoPerderSessao = callback; },
};
