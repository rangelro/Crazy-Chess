// A sessão guarda de quem é a partida, para outra conta no mesmo navegador não herdar o lugar.
export const storageService = {
  salvarSessao: (codigoSala, papel, tokenJogador, email) => {
    localStorage.setItem('sessao', JSON.stringify({ codigoSala, papel, tokenJogador, email }));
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
