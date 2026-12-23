import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';
import type { Page } from 'playwright-core';
import { CAMERA_FOV, getPlayerCamera } from '../frontend/src/game3d/view.js';
import { subirJogo, vez } from './apoio.js';

const THREE = createRequire(new URL('../frontend/package.json', import.meta.url))('three');
let jogo: Awaited<ReturnType<typeof subirJogo>>;
before(async () => { jogo = await subirJogo({ webgl: true }); });
after(() => jogo.fim());

// Clica no ponto da tela onde a câmera do jogo projeta a casa, a uma altura do tabuleiro.
async function clicar(p: Page, casa: string, altura = 0.06, lado = 1) {
  const r = (await p.locator('canvas').boundingBox())!;
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, r.width / r.height, 0.1, 60);
  const { position, target } = getPlayerCamera(r.width / r.height);
  camera.position.set(...position);
  camera.lookAt(...target);
  camera.updateMatrixWorld();
  const v = new THREE.Vector3((casa.charCodeAt(0) - 100.5) * lado, altura, (4.5 - Number(casa[1])) * lado).project(camera);
  await p.mouse.click(r.x + ((v.x + 1) / 2) * r.width, r.y + ((1 - v.y) / 2) * r.height);
}

const pedidas = (p: Page) => {
  const casas: string[] = [];
  p.on('websocket', (ws) => ws.on('framesent', ({ payload }) => {
    const m = JSON.parse(String(payload));
    if (m.acao === 'PEDIR_MOVIMENTOS_VALIDOS') casas.push('abcdefgh'[m.origem.coluna] + (8 - m.origem.linha));
  }));
  return casas;
};

async function proxima(casas: string[], indice: number) {
  for (let i = 0; i < 100 && casas.length <= indice; i++) await new Promise((r) => setTimeout(r, 100));
  return casas[indice];
}

// A cena demora a montar sem placa de vídeo: insiste numa peça qualquer até o tabuleiro responder.
async function pronto(p: Page, casas: string[], casa: string, lado = 1) {
  await p.locator('canvas').waitFor();
  while (!casas.length) { await clicar(p, casa, 0.06, lado); await p.waitForTimeout(700); }
  await p.waitForTimeout(800);
}

test('clicar em qualquer altura da peça escolhe a peça, e os dois lados jogam', { timeout: 90_000 }, async () => {
  const { brancas, pretas } = await jogo.par();
  const casas = pedidas(brancas);
  await brancas.reload();
  await vez(brancas);
  await pronto(brancas, casas, 'a2');
  for (const [casa, altura] of [['e1', 0.9], ['d1', 0.7], ['b1', 0.7], ['e2', 0.65]] as const) {
    const antes = casas.length;
    await clicar(brancas, casa, altura);
    assert.equal(await proxima(casas, antes), casa, `${casa} na altura ${altura}`);
    await brancas.waitForTimeout(800); // a resposta precisa destravar o tabuleiro
  }
  await clicar(brancas, 'e4');
  await vez(pretas);
  const dasPretas = pedidas(pretas);
  await pretas.reload();
  await vez(pretas);
  await pronto(pretas, dasPretas, 'a7', -1);
  const antes = dasPretas.length;
  await clicar(pretas, 'e7', 0.5, -1);
  assert.equal(await proxima(dasPretas, antes), 'e7');
  await pretas.waitForTimeout(800);
  await clicar(pretas, 'e5', 0.06, -1);
  await vez(brancas);
});
