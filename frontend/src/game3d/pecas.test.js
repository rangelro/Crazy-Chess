import { describe, expect, it } from 'vitest';
import { RASTRO_VAZIO, rastrearPecas } from './pecas';

const montar = (casas) => {
  const tabuleiro = Array.from({ length: 8 }, () => Array(8).fill(null));
  casas.forEach(([linha, coluna, cor, tipo]) => { tabuleiro[linha][coluna] = { cor, tipo }; });
  return tabuleiro;
};
const idEm = ({ pecas }, linha, coluna) => pecas.find((p) => p.linha === linha && p.coluna === coluna)?.id;
const peoes = [0, 1, 2, 3, 4].map((coluna) => [6, coluna, 'branco', 'peao']);

describe('rastrearPecas', () => {
  it('muda só a peça que andou', () => {
    const antes = rastrearPecas(RASTRO_VAZIO, montar(peoes));
    const depois = rastrearPecas(antes, montar([...peoes.slice(0, 4), [4, 4, 'branco', 'peao']]));
    [0, 1, 2, 3].forEach((c) => expect(idEm(depois, 6, c)).toBe(idEm(antes, 6, c)));
    expect(idEm(depois, 4, 4)).toBe(idEm(antes, 6, 4));
    expect(depois.capturadas).toEqual([]);
  });

  it('leva os poderes ativos junto com a peça', () => {
    const tabuleiro = montar([[6, 0, 'branco', 'peao'], [6, 1, 'branco', 'peao']]);
    tabuleiro[6][1].modificadores = ['marcha_lateral'];
    expect(rastrearPecas(RASTRO_VAZIO, tabuleiro).pecas.map((p) => p.modificadores)).toEqual([[], ['marcha_lateral']]);
  });

  it('separa a peça capturada da que capturou', () => {
    const antes = rastrearPecas(RASTRO_VAZIO, montar([[4, 4, 'branco', 'peao'], [3, 3, 'preto', 'peao'], [1, 0, 'preto', 'peao']]));
    const depois = rastrearPecas(antes, montar([[3, 3, 'branco', 'peao'], [1, 0, 'preto', 'peao']]));
    expect(idEm(depois, 3, 3)).toBe(idEm(antes, 4, 4));
    expect(depois.capturadas.map((p) => p.id)).toEqual([idEm(antes, 3, 3)]);
  });

  it('mantém o id nos dois lados do roque e na promoção', () => {
    const antes = rastrearPecas(RASTRO_VAZIO, montar([[7, 4, 'branco', 'rei'], [7, 7, 'branco', 'torre'], [1, 0, 'branco', 'peao']]));
    const roque = rastrearPecas(antes, montar([[7, 6, 'branco', 'rei'], [7, 5, 'branco', 'torre'], [1, 0, 'branco', 'peao']]));
    expect([idEm(roque, 7, 6), idEm(roque, 7, 5)]).toEqual([idEm(antes, 7, 4), idEm(antes, 7, 7)]);
    const promovida = rastrearPecas(roque, montar([[7, 6, 'branco', 'rei'], [7, 5, 'branco', 'torre'], [0, 0, 'branco', 'rainha']]));
    expect(idEm(promovida, 0, 0)).toBe(idEm(antes, 1, 0));
  });
});
