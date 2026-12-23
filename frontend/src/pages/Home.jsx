import styles from './Home.module.css';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Button from '../components/Button';
import Input from '../components/Input';
import LequeDeCartas from '../components/LequeDeCartas';
import { socketService } from '../services/socket';
import { storageService } from '../services/storage';
import { useAuth } from '../auth/AuthContext';

const cheia = (sala) => sala.brancoConectado && sala.pretoConectado;

function situacao(sala) {
  if (cheia(sala)) return 'Partida em andamento';
  return sala.brancoConectado ? 'Você joga de preto' : 'Você joga de branco';
}

export default function Home() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [codigoSala, setCodigoSala] = useState('');
  const [salas, setSalas] = useState(null); // null: ainda sem resposta do servidor
  const [semConexao, setSemConexao] = useState(false);
  const [ocupado, setOcupado] = useState(null); // 'criar' ou o código da sala
  const [erro, setErro] = useState('');

  useEffect(() => {
    // O servidor reenvia a lista a cada mudança, então ela se mantém atual sozinha.
    const unsubscribe = socketService.onMessage((message) => {
      if (message.action !== 'SALAS_ATIVAS') return;
      setSemConexao(false);
      setSalas([...(message.salas || [])].sort((a, b) => cheia(a) - cheia(b)));
    });
    socketService.connect()
      .then(() => socketService.send('LISTAR_SALAS'))
      .catch(() => setSemConexao(true));
    return unsubscribe;
  }, []);

  const abrirPartida = async (alvo, acao, dados) => {
    setOcupado(alvo);
    setErro('');

    try {
      const response = await socketService.request(
        acao,
        dados,
        (message) => message.action === 'SALA_ATRIBUIDA' || message.action === 'ERRO_SALA'
      );

      if (response.action === 'ERRO_SALA') {
        setErro(response.mensagem || 'Não foi possível abrir a sala.');
        return;
      }

      const { codigo, papel, tokenJogador } = response.sala;
      if (papel === 'espectador') {
        socketService.send('SAIR_SALA');
        setErro(`A sala ${codigo} já está cheia.`);
        return;
      }

      storageService.salvarSessao(codigo, papel, tokenJogador);
      navigate('/game', { state: { codigoSala: codigo, papel, tokenJogador } });
    } catch {
      setErro('O servidor não respondeu. Tente novamente em instantes.');
    } finally {
      setOcupado(null);
    }
  };

  const entrar = (codigo) => abrirPartida(codigo, 'ENTRAR_SALA', { codigoSala: codigo });

  const handleSubmitCodigo = (event) => {
    event.preventDefault();
    const codigo = codigoSala.trim().toUpperCase();
    if (!codigo) {
      setErro('Digite o código da sala.');
      return;
    }
    entrar(codigo);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>Crazy Chess</span>
        <span className={styles.user}>
          <span className={styles.userName}>{user?.nome}</span>
          <button type="button" className={styles.logout} onClick={logout}>Sair</button>
        </span>
      </header>

      <main className={styles.main}>
        <section className={styles.play}>
          <h1>Xadrez com cartas na manga</h1>
          <p className={styles.lede}>As regras de sempre, mais três cartas na sua mão para virar a partida.</p>

          <Button size="lg" fullWidth onClick={() => abrirPartida('criar', 'CRIAR_SALA', {})} disabled={ocupado !== null}>
            {ocupado === 'criar' ? 'Criando sala...' : 'Criar sala'}
          </Button>

          <form className={styles.join} onSubmit={handleSubmitCodigo}>
            <Input
              label="Tem um código?"
              placeholder="Ex.: 5A2B4F"
              value={codigoSala}
              onChange={(event) => setCodigoSala(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <Button type="submit" variant="secondary" disabled={ocupado !== null}>Entrar</Button>
          </form>

          {erro && <p className={styles.error} role="alert">{erro}</p>}
        </section>

        <LequeDeCartas className={styles.cards} />

        <section className={styles.rooms} aria-labelledby="salas-titulo">
          <h2 id="salas-titulo">Salas abertas</h2>
          {salas?.length ? (
            <ul className={styles.roomList}>
              {salas.map((sala) => (
                <li key={sala.codigo} className={styles.room}>
                  <span className={styles.roomInfo}>
                    <strong>{sala.codigo}</strong>
                    <span>{situacao(sala)}</span>
                  </span>
                  {!cheia(sala) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => entrar(sala.codigo)}
                      disabled={ocupado !== null}
                      aria-label={`Entrar na sala ${sala.codigo}`}
                    >
                      {ocupado === sala.codigo ? 'Entrando...' : 'Entrar'}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty}>
              {salas
                ? 'Nenhuma sala aberta agora. Crie a sua e envie o código para alguém.'
                : semConexao ? 'Sem conexão com o servidor.' : 'Buscando salas...'}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
