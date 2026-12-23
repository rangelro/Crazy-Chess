import styles from './Game.module.css';
import { useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Button from '../components/Button';
import Modal from '../components/Modal';
import IlustracaoCarta, { CARTAS } from '../components/IlustracaoCarta';
import ChessBoard2D from '../components/ChessBoard2D';
import ChessBoard3D from '../components/ChessBoard3D';
import { socketService } from '../services/socket';
import { storageService } from '../services/storage';
import { useAuth } from '../auth/AuthContext';

function keyCasa(casa) {
  return `${casa.linha}-${casa.coluna}`;
}

const EMPATES = {
  afogamento: 'afogamento',
  empate_repeticao: 'repetição de posições',
  empate_50_lances: '50 lances sem captura',
  empate_75_lances: '75 lances sem captura',
  empate_material_insuficiente: 'falta de peças para dar mate',
};

export default function Game() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [sala, setSala] = useState(null);
  const [jogadorCor, setJogadorCor] = useState(null);
  const [oponente, setOponente] = useState(false);
  const [conexao, setConexao] = useState('desconectado');
  const [opcoesRevive, setOpcoesRevive] = useState([]);
  const [casaSelecionada, setCasaSelecionada] = useState(null);
  const [movimentosPermitidos, setMovimentosPermitidos] = useState([]);
  const [solicitandoMovimentos, setSolicitandoMovimentos] = useState(false);
  const [erroJogo, setErroJogo] = useState('');
  const [cartaSelecionada, setCartaSelecionada] = useState(null);
  const [reviveDestinoPendente, setReviveDestinoPendente] = useState(null);
  const [threeUnavailable, setThreeUnavailable] = useState(false);
  const [promocaoPendente, setPromocaoPendente] = useState(null);

  useEffect(() => {
    const sessao = storageService.carregarSessao(user.email);
    if (!sessao) {
      navigate('/', { replace: true });
      return undefined;
    }

    const { codigoSala, tokenJogador } = sessao;
    setJogadorCor(sessao.papel);
    let posicao = null;

    const unsubscribe = socketService.onMessage((message) => {
      if (message.action === 'ESTADO_ATUALIZADO') {
        const { estado } = message;
        if (estado.codigoSala !== codigoSala) return;
        setSala(estado);
        setOponente(estado.jogadores[sessao.papel === 'branco' ? 'preto' : 'branco'].conectado);
        // Entrada e saída do oponente também geram estado: só um lance ou uma carta desfaz a seleção.
        const novaPosicao = JSON.stringify([estado.tabuleiro, estado.turno, estado.maoAtual.length, estado.resultado]);
        if (novaPosicao === posicao) return;
        posicao = novaPosicao;
        setErroJogo('');
        setCasaSelecionada(null);
        setMovimentosPermitidos([]);
        setReviveDestinoPendente(null);
        setCartaSelecionada(null);
        setPromocaoPendente(null);
      } else if (message.action === 'MOVIMENTOS_PERMITIDOS') {
        setOpcoesRevive(message.opcoesReviviveis || []);
      } else if (message.action === 'ERRO_CARTA') {
        setErroJogo(message.mensagem);
      } else if (message.action === 'ERRO_SALA') {
        storageService.limparSessao();
        navigate('/', { replace: true, state: { aviso: `Não deu para voltar à sala ${codigoSala}: ${message.mensagem}` } });
      } else if (message.action === 'PROMOCAO_PENDENTE') {
        setPromocaoPendente({ origem: message.origem, destino: message.destino, opcoes: message.opcoes || [] });
      }
    });

    // Vale para a abertura da tela e para cada reconexão: reentrar faz o servidor reenviar o estado.
    const pararStatus = socketService.onStatus((status) => {
      setConexao(status);
      if (status === 'conectado') socketService.send('ENTRAR_SALA', { codigoSala, tokenJogador });
    });
    socketService.connect().catch(() => {});

    return () => {
      unsubscribe();
      pararStatus();
    };
  }, []);

  const handleSairSala = () => {
    storageService.limparSessao();
    socketService.send('SAIR_SALA');
    navigate('/');
  };

  const partidaEncerrada = sala?.resultado?.estado && !['em_andamento', 'xeque'].includes(sala.resultado.estado);
  const desfecho = !partidaEncerrada ? null
    : sala.resultado.vencedor ? (sala.resultado.vencedor === jogadorCor ? 'Você venceu!' : 'Você perdeu') : 'Empate';
  const motivoFim = !partidaEncerrada ? '' : sala.resultado.vencedor ? 'Xeque-mate' : `Por ${EMPATES[sala.resultado.estado] ?? 'acordo'}`;
  const ehMeuTurno = sala?.turno === jogadorCor && !partidaEncerrada;
  const minhaMao = sala?.maoAtual || [];

  const solicitarMovimentos = async (origem, cartaId = null) => {
    setErroJogo('');
    setSolicitandoMovimentos(true);

    try {
      const response = await socketService.request(
        'PEDIR_MOVIMENTOS_VALIDOS',
        { origem, ...(cartaId ? { cartaId } : {}) },
        (message) => message.action === 'MOVIMENTOS_PERMITIDOS',
        3000
      );

      setCasaSelecionada(origem);
      setMovimentosPermitidos(response.movimentos || []);
      if (cartaId === 'reviver_aliado') {
        setErroJogo(response.movimentos?.length ? '' : 'Para reviver, escolha um bispo seu com uma casa livre ao lado. É preciso já ter perdido uma peça.');
      }
    } catch (error) {
      setCasaSelecionada(null);
      setMovimentosPermitidos([]);
      setErroJogo('Não foi possível obter movimentos válidos agora.');
    } finally {
      setSolicitandoMovimentos(false);
    }
  };

  const usarCartaSelecionada = () => {
    if (!cartaSelecionada) {
      setErroJogo('Selecione uma carta da sua mão.');
      return;
    }

    if (!casaSelecionada) {
      setErroJogo('Selecione uma peça sua no tabuleiro para usar a carta.');
      return;
    }

    if (cartaSelecionada.id === 'reviver_aliado') {
      setErroJogo('Com Reviver, selecione uma casa destacada para posicionar a peça revivida.');
      return;
    }

    socketService.send('USAR_CARTA', {
      cartaId: cartaSelecionada.id,
      origem: casaSelecionada,
    });

    setCartaSelecionada(null);
    setCasaSelecionada(null);
    setMovimentosPermitidos([]);
    setErroJogo('');
  };

  const toggleCarta = async (carta, indice) => {
    const proximaCarta = cartaSelecionada?.indice === indice ? null : { ...carta, indice };
    setCartaSelecionada(proximaCarta);
    setErroJogo('');

    if (casaSelecionada) {
      await solicitarMovimentos(casaSelecionada, proximaCarta?.id || null);
    }
  };

  const enviarMovimento = (destino) => {
    if (!casaSelecionada) {
      return;
    }

    if (cartaSelecionada?.id === 'reviver_aliado') {
      if (opcoesRevive.length === 0) {
        setErroJogo('Nenhuma peça no cemitério para reviver.');
        return;
      }

      setReviveDestinoPendente({ origem: casaSelecionada, destino });
      return;
    }

    if (cartaSelecionada) {
      setErroJogo(`Toque em "Aplicar na peça" para usar ${cartaSelecionada.nome}, ou desmarque a carta para mover sem ela.`);
      return;
    }

    socketService.send('TENTATIVA_MOVIMENTO', {
      origem: casaSelecionada,
      destino,
    });

    setCasaSelecionada(null);
    setMovimentosPermitidos([]);
  };

  const confirmarPromocao = (promocao) => {
    if (!promocaoPendente) return;
    socketService.send('TENTATIVA_MOVIMENTO', { ...promocaoPendente, promocao });
    setPromocaoPendente(null);
    setCasaSelecionada(null);
    setMovimentosPermitidos([]);
  };

  const handleClickCasa = (linha, coluna) => {
    if (!sala || !sala.tabuleiro) {
      return;
    }

    const destino = { linha, coluna };
    const destinoKey = keyCasa(destino);
    const ehDestinoValido = movimentosPermitidos.some((casa) => keyCasa(casa) === destinoKey);

    if (ehDestinoValido) {
      enviarMovimento(destino);
      return;
    }

    const peca = sala.tabuleiro[linha][coluna];

    if (!peca) {
      setCasaSelecionada(null);
      setMovimentosPermitidos([]);
      return;
    }

    if (!ehMeuTurno || peca.cor !== jogadorCor || solicitandoMovimentos) {
      return;
    }

    if (casaSelecionada && casaSelecionada.linha === linha && casaSelecionada.coluna === coluna) {
      setCasaSelecionada(null);
      setMovimentosPermitidos([]);
      return;
    }

    solicitarMovimentos({ linha, coluna }, cartaSelecionada?.id || null);
  };

  const renderizarTabuleiro = () => {
    if (!sala?.tabuleiro) {
      return <div className={styles.placeholder}>{conexao === 'conectado' ? 'Abrindo a partida...' : 'Conectando ao servidor...'}</div>;
    }

    const boardProps = {
      tabuleiro: sala.tabuleiro,
      jogadorCor,
      casaSelecionada,
      movimentosPermitidos,
      onSquareClick: handleClickCasa,
      disabled: solicitandoMovimentos || partidaEncerrada || conexao !== 'conectado',
    };

    return threeUnavailable
      ? <ChessBoard2D {...boardProps} />
      : <ChessBoard3D {...boardProps} onFallback={() => setThreeUnavailable(true)} />;
  };

  return (
    <div className={styles.container}>
      <div className={styles.gameContainer}>
        <div className={styles.header}>
          <div className={styles.identity}>
            <span className={styles.eyebrow}>Crazy Chess</span>
            <strong>{desfecho ?? (ehMeuTurno ? 'Sua vez de jogar' : 'Aguardando jogada')}</strong>
          </div>
          <div className={styles.playerInfo}>
            <span className={styles.playerBadge}>
              <i className={`${styles.pieceColor} ${jogadorCor === 'branco' ? styles.pieceColorLight : styles.pieceColorDark}`} />
              Você joga de {jogadorCor}
            </span>
            <span className={`${styles.connectionBadge} ${oponente ? styles.connected : ''}`}>
              <i />
              {oponente ? 'Oponente conectado' : 'Aguardando oponente'}
            </span>
          </div>
          <button type="button" className={styles.exitButton} onClick={handleSairSala}>
            Sair
          </button>
        </div>

        <main className={styles.boardContainer}>
          <div className={styles.tabuleiro}>
            {renderizarTabuleiro()}
          </div>
          {threeUnavailable && <p className={styles.fallbackNotice}>Modo 2D ativo</p>}
        </main>

        <aside className={`${styles.panel} ${styles.matchPanel}`}>
          <span className={styles.panelLabel}>Partida</span>
          {sala && (
            <dl className={styles.matchDetails}>
              <div><dt>Sala</dt><dd>{sala.codigoSala}</dd></div>
              <div><dt>Turno</dt><dd>{sala.turno}</dd></div>
              <div><dt>Estado</dt><dd className={ehMeuTurno ? styles.yourTurn : ''}>{partidaEncerrada ? motivoFim : sala.reiEmXeque ? 'Xeque' : ehMeuTurno ? 'Sua vez' : 'Oponente'}</dd></div>
            </dl>
          )}
          {conexao === 'desconectado' && <p className={styles.errorMessage} role="status">Sem conexão. Tentando voltar à partida...</p>}
          {conexao === 'substituido' && (
            <p className={styles.errorMessage} role="status">
              Esta partida foi aberta em outra aba ou aparelho.{' '}
              <button type="button" className={styles.linkButton} onClick={() => socketService.connect().catch(() => {})}>Jogar aqui</button>
            </p>
          )}
          {erroJogo && <p className={styles.errorMessage} role="alert">{erroJogo}</p>}
        </aside>

        <aside className={`${styles.panel} ${styles.handPanel}`}>
          <div className={styles.panelHeading}>
            <span className={styles.panelLabel}>Sua mão</span>
            <span className={styles.cardCount}>{minhaMao.length}</span>
          </div>
          {minhaMao.length === 0 ? (
            <p className={styles.emptyHand}>Sem cartas disponíveis.</p>
          ) : (
            <div className={styles.handGrid}>
              {minhaMao.map((carta, indice) => {
                const ativa = cartaSelecionada?.indice === indice;

                return (
                  <button
                    key={indice}
                    type="button"
                    className={`${styles.handCard} ${ativa ? styles.handCardActive : ''}`}
                    onClick={() => toggleCarta(carta, indice)}
                    aria-pressed={ativa}
                  >
                    <IlustracaoCarta id={carta.id} className={styles.handArt} />
                    <span className={styles.handText}>
                      <strong>{carta.nome}</strong>
                      <span>{CARTAS[carta.id]?.texto ?? carta.descricao}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {cartaSelecionada && (
            <div className={styles.cardActions}>
              <p><strong>{cartaSelecionada.nome}:</strong> {cartaSelecionada.descricao}</p>
              {cartaSelecionada.id !== 'reviver_aliado' && (
                <Button className={styles.applyButton} variant="success" size="sm" onClick={usarCartaSelecionada}>
                  Aplicar na peça
                </Button>
              )}
            </div>
          )}
        </aside>

        <Modal
          isOpen={Boolean(reviveDestinoPendente)}
          title="Qual peça volta ao jogo?"
          size="md"
          onClose={() => setReviveDestinoPendente(null)}
        >
          <div className={styles.reviveOptions}>
            {opcoesRevive.length === 0 ? (
              <p>Nenhuma peça disponível para reviver</p>
            ) : (
              <div className={styles.optionsList}>
                {opcoesRevive.map((opcao, idx) => (
                  <Button
                    key={idx}
                    variant="primary"
                    fullWidth
                    className={styles.reviveButton}
                    onClick={() => {
                      socketService.send('USAR_CARTA', {
                        cartaId: 'reviver_aliado',
                        ...reviveDestinoPendente,
                        indiceRevivido: opcao.indice,
                      });
                      setReviveDestinoPendente(null);
                      setCartaSelecionada(null);
                    }}
                  >
                    Reviver {opcao.tipo === 'peao' ? 'peão' : opcao.tipo}
                  </Button>
                ))}
              </div>
            )}
          </div>
        </Modal>

        <Modal isOpen={Boolean(promocaoPendente)} title="Promover peão" onClose={() => setPromocaoPendente(null)}>
          <div className={styles.optionsList}>
            {(promocaoPendente?.opcoes || []).map((tipo) => (
              <Button key={tipo} variant="primary" fullWidth onClick={() => confirmarPromocao(tipo)}>
                Promover para {tipo}
              </Button>
            ))}
          </div>
        </Modal>
      </div>
    </div>
  );
}
