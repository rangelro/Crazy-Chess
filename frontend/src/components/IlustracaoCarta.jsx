import styles from './IlustracaoCarta.module.css';

// `poder` é a marca exibida no tabuleiro sobre a peça que recebeu a carta.
// \uFE0E força o glifo de texto; sem ele alguns sistemas desenham o peão como emoji.
export const CARTAS = {
  marcha_lateral: { simbolo: '♟\uFE0E', poder: '↔\uFE0E', nome: 'Marcha Lateral', texto: 'Um peão anda uma casa para o lado.' },
  salto_cavaleiro: { simbolo: '♞\uFE0E', poder: '♞\uFE0E', nome: 'Salto do Cavalo', texto: 'Qualquer peça salta em L.' },
  reviver_aliado: { simbolo: '♝\uFE0E', nome: 'Reviver Aliado', texto: 'Sacrifique um bispo e traga de volta uma peça capturada.' },
};

// O tamanho do símbolo acompanha o font-size definido em className.
export default function IlustracaoCarta({ id, className = '' }) {
  return <span className={`${styles.arte} ${className}`} aria-hidden="true">{CARTAS[id]?.simbolo}</span>;
}
