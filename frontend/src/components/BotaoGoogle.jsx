import { useEffect, useRef, useState } from 'react';
import { authService } from '../services/auth';

let script = null;

function carregarGoogle() {
  script ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = 'https://accounts.google.com/gsi/client';
    tag.async = true;
    tag.onload = () => resolve(window.google);
    tag.onerror = () => { script = null; tag.remove(); reject(new Error('Não foi possível carregar o Google.')); };
    document.head.append(tag);
  });
  return script;
}

// Botão oficial do Google. Não aparece se o servidor não tiver GOOGLE_CLIENT_ID.
export default function BotaoGoogle({ onCredential, className }) {
  const alvo = useRef(null);
  const callback = useRef(onCredential);
  callback.current = onCredential;
  const [clientId, setClientId] = useState(null);
  const [falhou, setFalhou] = useState(false);

  useEffect(() => {
    let ativo = true;
    authService.config().then(({ googleClientId }) => { if (ativo) setClientId(googleClientId); }).catch(() => {});
    return () => { ativo = false; };
  }, []);

  useEffect(() => {
    if (!clientId) return undefined;
    let ativo = true;
    carregarGoogle().then((google) => {
      if (!ativo || !alvo.current) return;
      google.accounts.id.initialize({ client_id: clientId, callback: ({ credential }) => callback.current(credential) });
      google.accounts.id.renderButton(alvo.current, {
        theme: 'filled_black', size: 'large', text: 'continue_with', locale: 'pt-BR',
        width: Math.min(400, Math.floor(alvo.current.clientWidth)),
      });
    }).catch(() => { if (ativo) setFalhou(true); });
    return () => { ativo = false; };
  }, [clientId]);

  if (!clientId) return null;

  return (
    <div className={className}>
      <span>ou</span>
      {falhou ? <p>O login com o Google não carregou. Entre com e-mail e senha.</p> : <div ref={alvo} />}
    </div>
  );
}
