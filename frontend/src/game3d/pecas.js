const mesmaPeca = (a, b) => a.cor === b.cor && a.tipo === b.tipo;

export const RASTRO_VAZIO = { tabuleiro: null, pecas: [], capturadas: [], proximoId: 0 };

// O servidor não identifica as peças; o id é mantido comparando o tabuleiro novo com o anterior.
export function rastrearPecas(anterior, tabuleiro) {
  const livres = new Set(anterior.pecas);
  const pecas = tabuleiro.flatMap((casas, linha) => casas.flatMap((peca, coluna) => (
    peca ? [{ id: null, tipo: peca.tipo, cor: peca.cor, modificadores: peca.modificadores ?? [], linha, coluna }] : []
  )));

  const casar = (criterio) => pecas.forEach((peca) => {
    if (peca.id !== null) return;
    const antiga = [...livres].find((candidata) => criterio(candidata, peca));
    if (!antiga) return;
    peca.id = antiga.id;
    livres.delete(antiga);
  });

  casar((a, b) => mesmaPeca(a, b) && a.linha === b.linha && a.coluna === b.coluna);
  casar(mesmaPeca);
  casar((a, b) => a.cor === b.cor && a.tipo === 'peao' && (b.linha === 0 || b.linha === 7)); // promoção

  let { proximoId } = anterior;
  pecas.forEach((peca) => { if (peca.id === null) peca.id = proximoId++; });

  return { tabuleiro, pecas, capturadas: [...livres], proximoId };
}
