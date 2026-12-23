import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import BotaoGoogle from '../components/BotaoGoogle';
import Button from '../components/Button';
import Input from '../components/Input';
import LequeDeCartas from '../components/LequeDeCartas';
import styles from './Auth.module.css';

const TEXTOS = {
  entrar: { titulo: 'Entre na partida', lede: 'Use sua conta para criar ou entrar em uma sala.', botao: 'Entrar' },
  criar: { titulo: 'Crie sua conta', lede: 'Uma conta identifica você nas salas e reconexões.', botao: 'Criar conta' },
  vincular: { titulo: 'Ligue sua conta ao Google', lede: 'Este e-mail já tem uma conta com senha. Digite a senha uma vez; depois, entre dos dois jeitos.', botao: 'Ligar e entrar' },
};

export default function Auth({ register = false }) {
  const { user, loading, ...auth } = useAuth();
  const [form, setForm] = useState({ nome: '', email: '', senha: '' });
  const [vinculo, setVinculo] = useState(null); // credencial do Google à espera da senha
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <div className="game-route-loading">Restaurando sessão...</div>;
  if (user) return <Navigate to="/" replace />;

  const modo = vinculo ? 'vincular' : register ? 'criar' : 'entrar';
  const { titulo, lede, botao } = TEXTOS[modo];
  const set = (campo) => (event) => setForm({ ...form, [campo]: event.target.value });

  const executar = async (acao) => {
    setBusy(true);
    setError('');
    try {
      await acao();
    } catch (erro) {
      setError(erro.message);
      return erro;
    } finally {
      setBusy(false);
    }
    return null;
  };

  const entrarComGoogle = async (recebida) => {
    const erro = await executar(() => auth.loginGoogle(recebida));
    if (!erro?.codigo?.startsWith('VINCULAR')) return;
    setError('');
    setForm((atual) => ({ ...atual, senha: '' }));
    setVinculo({ credential: recebida, podeAssumir: erro.codigo === 'VINCULAR_OU_ASSUMIR' });
  };

  const submit = (event) => {
    event.preventDefault();
    if (modo === 'criar' && form.nome.trim().length < 2) return setError('Informe seu nome.');
    if (form.senha.length < 8) return setError('A senha deve ter ao menos 8 caracteres.');
    if (modo === 'vincular') return executar(() => auth.loginGoogle(vinculo.credential, { senha: form.senha }));
    if (modo === 'criar') return executar(() => auth.register(form.nome, form.email, form.senha));
    return executar(() => auth.login(form.email, form.senha));
  };

  return (
    <main className={styles.page}>
      <form className={styles.form} onSubmit={submit}>
        <p className={styles.eyebrow}>CRAZY CHESS</p>
        <h1>{titulo}</h1>
        <p className={styles.lede}>{lede}</p>
        {modo === 'criar' && <Input label="Nome" value={form.nome} onChange={set('nome')} autoComplete="name" maxLength={60} />}
        {modo !== 'vincular' && <Input label="E-mail" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={254} />}
        <Input label="Senha" type="password" value={form.senha} onChange={set('senha')} autoComplete={modo === 'criar' ? 'new-password' : 'current-password'} />
        {error && <p className={styles.error} role="alert">{error}</p>}
        <Button type="submit" fullWidth size="lg" disabled={busy}>{busy ? 'Aguarde...' : botao}</Button>
        {modo === 'vincular' ? (
          <>
            {vinculo.podeAssumir && (
              <p className={styles.switch}>
                Não sabe a senha?{' '}
                <button type="button" disabled={busy} onClick={() => executar(() => auth.loginGoogle(vinculo.credential, { assumir: true }))}>
                  Usar só o Google
                </button>
                <br />
                A senha antiga deixa de valer.
              </p>
            )}
            <p className={styles.switch}><button type="button" onClick={() => { setVinculo(null); setError(''); }}>Cancelar</button></p>
          </>
        ) : (
          <>
            <BotaoGoogle className={styles.google} onCredential={entrarComGoogle} />
            <p className={styles.switch}>
              {register ? 'Já tem uma conta? ' : 'Ainda não tem uma conta? '}
              <Link to={register ? '/login' : '/registro'}>{register ? 'Entrar' : 'Criar conta'}</Link>
            </p>
          </>
        )}
      </form>
      <LequeDeCartas className={styles.cartas} />
    </main>
  );
}
