import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KNIGHT_BODY } from './cavalo';

// Corta os cantos do perfil (Chaikin) para o torneado sair curvo, sem facetas nem quinas vivas.
function smooth(points, rounds = 2) {
  let curve = points;
  for (let round = 0; round < rounds; round++) {
    curve = curve.flatMap(([x, y], i) => {
      if (i === curve.length - 1) return [];
      const [nx, ny] = curve[i + 1];
      return [[x * .75 + nx * .25, y * .75 + ny * .25], [x * .25 + nx * .75, y * .25 + ny * .75]];
    });
    curve = [points[0], ...curve, points.at(-1)];
  }
  return curve;
}

const turned = (points) => new THREE.LatheGeometry(smooth(points).map(([r, y]) => new THREE.Vector2(r, y)), 56);
const ball = (radius, x, y, z) => new THREE.SphereGeometry(radius, radius > .1 ? 40 : 16, radius > .1 ? 24 : 12).translate(x, y, z);

// Uma geometria por peça: menos chamadas de desenho do que uma malha por parte.
function join(parts) {
  return mergeGeometries(parts.map((part) => {
    part.deleteAttribute('uv');
    return part.index ? part : mergeVertices(part);
  }));
}

const BEVEL = { bevelEnabled: true, bevelThickness: .014, bevelSize: .014, bevelSegments: 2 };

function merlon(index, count) {
  const half = (Math.PI / count) * .62;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, .335, -half, half, false);
  shape.absarc(0, 0, .245, half, -half, true);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: .13, curveSegments: 6, ...BEVEL })
    .rotateX(-Math.PI / 2)
    .rotateY((index / count) * Math.PI * 2)
    .translate(0, .86, 0);
}

function cross() {
  const arm = [[-.034, .034], [-.07, .165], [.07, .165], [.034, .034]];
  const points = [0, 1, 2, 3].flatMap((turn) => arm.map(([x, y]) => (
    new THREE.Vector2(x, y).rotateAround(new THREE.Vector2(), -turn * Math.PI / 2)
  )));
  return new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: .05, ...BEVEL }).translate(0, 1.33, -.025);
}

export const PIECE_BODY = {
  peao: join([
    turned([
      [0, 0], [.34, 0], [.42, .05], [.42, .13], [.34, .19], [.29, .22], [.24, .31],
      [.18, .43], [.15, .56], [.24, .61], [.23, .67], [0, .69],
    ]),
    ball(.22, 0, .79, 0),
  ]),
  torre: join([
    turned([
      [0, 0], [.36, 0], [.45, .055], [.45, .14], [.36, .2], [.29, .25], [.24, .38], [.225, .58],
      [.28, .67], [.35, .71], [.355, .8], [.35, .885], [.29, .89], [.24, .885], [.235, .82], [0, .81],
    ]),
    ...Array.from({ length: 6 }, (_, index) => merlon(index, 6)),
  ]),
  cavalo: join([
    turned([[0, 0], [.37, 0], [.46, .055], [.46, .14], [.37, .2], [.33, .24], [.35, .29], [.34, .34], [0, .36]]),
    KNIGHT_BODY,
  ]),
  bispo: join([
    turned([
      [0, 0], [.36, 0], [.45, .055], [.45, .14], [.36, .2], [.28, .25], [.21, .42], [.16, .67],
      [.28, .73], [.28, .79], [.14, .83], [.21, .92], [.22, 1.01], [.14, 1.15], [.04, 1.23], [0, 1.23],
    ]),
    ball(.062, 0, 1.25, 0),
  ]),
  rainha: join([
    turned([
      [0, 0], [.38, 0], [.47, .06], [.47, .15], [.37, .21], [.3, .25], [.23, .45], [.175, .7],
      [.27, .76], [.27, .81], [.19, .85], [.25, .94], [.33, 1.05], [.29, 1.07], [.2, 1.02], [0, 1.09],
    ]),
    ...Array.from({ length: 9 }, (_, index) => {
      const angle = (index / 9) * Math.PI * 2;
      return ball(.052, Math.sin(angle) * .285, 1.075, Math.cos(angle) * .285);
    }),
    ball(.085, 0, 1.12, 0),
  ]),
  rei: join([
    turned([
      [0, 0], [.39, 0], [.48, .06], [.48, .15], [.38, .21], [.3, .26], [.24, .48], [.185, .76],
      [.28, .82], [.28, .87], [.19, .91], [.25, 1.0], [.31, 1.09], [.26, 1.13], [.1, 1.17], [.05, 1.2], [0, 1.2],
    ]),
    cross(),
  ]),
};

export const BISHOP_SLIT = new RoundedBoxGeometry(.045, .27, .1, 3, .018).rotateZ(-.6).translate(.05, 1.02, .165);
