import styles from './LequeDeCartas.module.css';

// \uFE0E força o glifo de texto; sem ele alguns sistemas desenham o peão como emoji.
const CARTAS = [
  { simbolo: '♟\uFE0E', nome: 'Marcha Lateral', texto: 'Um peão anda uma casa para o lado.' },
  { simbolo: '♞\uFE0E', nome: 'Salto do Cavalo', texto: 'Qualquer peça salta em L.' },
  { simbolo: '♝\uFE0E', nome: 'Reviver Aliado', texto: 'Sacrifique um bispo e traga de volta uma peça capturada.' },
];

export default function LequeDeCartas({ className = '' }) {
  return (
    <ul className={`${styles.leque} ${className}`} aria-label="Cartas especiais">
      {CARTAS.map(({ simbolo, nome, texto }) => (
        <li key={nome} className={styles.carta}>
          <span className={styles.simbolo} aria-hidden="true">{simbolo}</span>
          <strong>{nome}</strong>
          <span className={styles.texto}>{texto}</span>
        </li>
      ))}
    </ul>
  );
}
