import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const FRAME_SIZE = 8.96;
export const FRAME_HEIGHT = .36;

const PIXELS = 2048;
const LABEL_OFFSET = 4.25; // meio da faixa entre a última casa e a borda

export const FRAME_GEOMETRY = new RoundedBoxGeometry(FRAME_SIZE, FRAME_HEIGHT, FRAME_SIZE, 4, .06);

// Veios horizontais, levemente ondulados.
function drawGrain(ctx, size, lines, strength) {
  for (let i = 0; i < lines; i++) {
    const y = Math.random() * size;
    const wave = size * .012;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * .3, y + (Math.random() - .5) * wave, size * .7, y + (Math.random() - .5) * wave, size, y);
    ctx.lineWidth = size * (.0008 + Math.random() * .004);
    ctx.strokeStyle = Math.random() < .6 ? `rgba(30, 14, 4, ${Math.random() * strength})` : `rgba(255, 236, 205, ${Math.random() * strength * .6})`;
    ctx.stroke();
  }
}

// Cinza quase branco: multiplica a cor de cada casa.
export function createGrainTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4f0ea';
  ctx.fillRect(0, 0, 1024, 1024);
  drawGrain(ctx, 1024, 260, .15);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 16;
  return texture;
}

// Cada casa mostra um pedaço diferente do veio, como tábuas distintas.
export const SQUARE_GEOMETRIES = Array.from({ length: 64 }, (_, index) => {
  const geometry = new THREE.BoxGeometry(1, .12, 1);
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * .5 + (index * .377) % 1, uv.getY(i) * .5 + (index * .619) % 1);
  }
  return geometry;
});

const toPixel = (value) => (value / FRAME_SIZE + .5) * PIXELS;

// Topo da moldura em uma única textura: madeira, filete e coordenadas legíveis para quem joga.
export function createFrameTexture(cor) {
  const canvas = document.createElement('canvas');
  canvas.width = PIXELS;
  canvas.height = PIXELS;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#3a281e';
  ctx.fillRect(0, 0, PIXELS, PIXELS);
  // quatro ripas com o veio no próprio comprimento, unidas em meia-esquadria
  for (let side = 0; side < 4; side++) {
    ctx.save();
    ctx.translate(PIXELS / 2, PIXELS / 2);
    ctx.rotate(side * Math.PI / 2);
    ctx.translate(-PIXELS / 2, -PIXELS / 2);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(PIXELS, 0);
    ctx.lineTo(PIXELS / 2, PIXELS / 2);
    ctx.closePath();
    ctx.clip();
    drawGrain(ctx, PIXELS, 700, .13);
    ctx.restore();
  }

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
  texture.anisotropy = 16;
  return texture;
}
