import { useEffect, useId, useRef } from 'react';
import styles from './Modal.module.css';

export default function Modal({ isOpen, onClose, children, title = '', size = 'md' }) {
  const id = useId();
  const caixa = useRef(null);

  useEffect(() => {
    if (isOpen) caixa.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'auto';
    }
    return () => {
      document.body.style.overflow = 'auto';
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <>
      <div className={styles.overlay} onClick={onClose} />
      <div
        ref={caixa}
        className={`${styles.modal} ${styles[size]}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? id : undefined}
        tabIndex={-1}
        onKeyDown={(event) => { if (event.key === 'Escape') onClose?.(); }}
      >
        {title && <div id={id} className={styles.header}>{title}</div>}
        <div className={styles.body}>{children}</div>
      </div>
    </>
  );
}
