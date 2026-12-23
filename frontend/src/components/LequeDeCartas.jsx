import IlustracaoCarta, { CARTAS } from './IlustracaoCarta';
import styles from './LequeDeCartas.module.css';

export default function LequeDeCartas({ className = '' }) {
  return (
    <ul className={`${styles.leque} ${className}`} aria-label="Cartas especiais">
      {Object.entries(CARTAS).map(([id, { nome, texto }]) => (
        <li key={id} className={styles.carta}>
          <IlustracaoCarta id={id} className={styles.simbolo} />
          <strong>{nome}</strong>
          <span className={styles.texto}>{texto}</span>
        </li>
      ))}
    </ul>
  );
}
