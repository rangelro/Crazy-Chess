import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const FRAME_SIZE = 8.96;
export const FRAME_HEIGHT = .36;

const PIXELS = 2048;
const LABEL_OFFSET = 4.25; // meio da faixa entre a última casa e a borda

export const FRAME_GEOMETRY = new RoundedBoxGeometry(FRAME_SIZE, FRAME_HEIGHT, FRAME_SIZE, 4, .06);

const toPixel = (value) => (value / FRAME_SIZE + .5) * PIXELS;

// Topo da moldura em uma única textura: madeira, filete e coordenadas legíveis para quem joga.
export function createFrameTexture(cor) {
  const canvas = document.createElement('canvas');
  canvas.width = PIXELS;
  canvas.height = PIXELS;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3a281e';
  ctx.fillRect(0, 0, PIXELS, PIXELS);

  ctx.strokeStyle = '#b8955a';
  ctx.lineWidth = 7;
  const inset = toPixel(-4.05);
  ctx.strokeRect(inset, inset, PIXELS - inset * 2, PIXELS - inset * 2);

  ctx.fillStyle = '#d9bd85';
  ctx.font = '600 58px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = (text, x, z) => {
    ctx.save();
    ctx.translate(toPixel(x), toPixel(z));
    if (cor === 'preto') ctx.rotate(Math.PI); // o tabuleiro gira 180° para as pretas
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  for (let i = 0; i < 8; i++) {
    [-LABEL_OFFSET, LABEL_OFFSET].forEach((edge) => {
      label('abcdefgh'[i], i - 3.5, edge);
      label(String(8 - i), edge, i - 3.5);
    });
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
