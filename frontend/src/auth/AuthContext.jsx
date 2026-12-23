import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { authService } from '../services/auth';
import { socketService } from '../services/socket';
import { storageService } from '../services/storage';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authService.onSessaoPerdida(() => {
      socketService.disconnect();
      setUser(null);
    });
    authService.refresh()
      .then(({ usuario }) => setUser(usuario))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  const value = useMemo(() => {
    const entrar = async (requisicao) => {
      const { usuario } = await requisicao;
      socketService.disconnect(); // não reaproveita o socket de outra conta
      setUser(usuario);
    };

    return {
      user,
      loading,
      login: (...dados) => entrar(authService.login(...dados)),
      register: (...dados) => entrar(authService.register(...dados)),
      loginGoogle: (...dados) => entrar(authService.loginGoogle(...dados)),
      logout: async () => {
        await authService.logout(); // se falhar, o cookie continua valendo: a tela avisa em vez de fingir que saiu
        storageService.limparSessao();
        socketService.disconnect();
        setUser(null);
      },
    };
  }, [user, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
