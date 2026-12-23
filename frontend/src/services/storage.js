// Guarda qual partida reabrir e de qual conta, para outra conta no mesmo navegador não tentar voltar a ela.
export const storageService = {
  salvarSessao: (codigoSala, papel, email) => {
    localStorage.setItem('sessao', JSON.stringify({ codigoSala, papel, email }));
  },

  carregarSessao: (email) => {
    try {
      const sessao = JSON.parse(localStorage.getItem('sessao'));
      return sessao?.codigoSala && sessao.email === email ? sessao : null;
    } catch {
      return null;
    }
  },

  limparSessao: () => localStorage.removeItem('sessao'),
};
