import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const RING = 24;

// Superfície ao longo de uma curva no plano XY. Cada seção é [x, y, raio no plano, raio lateral].
function loft(sections, steps) {
  const center = new THREE.CatmullRomCurve3(sections.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const radii = new THREE.CatmullRomCurve3(sections.map(([, , a, b]) => new THREE.Vector3(a, b, 0)));
  const positions = [];
  const index = [];

  for (let i = 0; i <= steps; i++) {
    const p = center.getPoint(i / steps);
    const t = center.getTangent(i / steps);
    const { x: a, y: b } = radii.getPoint(i / steps);
    for (let j = 0; j < RING; j++) {
      const angle = (j / RING) * Math.PI * 2;
      const side = Math.cos(angle) * a;
      positions.push(p.x - t.y * side, p.y + t.x * side, Math.sin(angle) * b);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < RING; j++) {
      const k = (j + 1) % RING;
      const [a, b, c, d] = [i * RING + j, i * RING + k, (i + 1) * RING + j, (i + 1) * RING + k];
      index.push(a, b, c, b, d, c);
    }
  }
  [[0, sections[0]], [steps, sections.at(-1)]].forEach(([i, [x, y]]) => {
    const pole = positions.length / 3;
    positions.push(x, y, 0);
    for (let j = 0; j < RING; j++) {
      const pair = [i * RING + j, i * RING + ((j + 1) % RING)];
      index.push(pole, ...(i === 0 ? pair.reverse() : pair));
    }
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function placed(geometry, position, rotation = [0, 0, 0], scale = [1, 1, 1]) {
  geometry.deleteAttribute('uv');
  return geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
    new THREE.Vector3(...scale),
  ));
}

const bothSides = (build) => [build(1), build(-1)];

// Quase de perfil para quem joga, que é como se reconhece um cavalo.
const TURN = Math.PI * .1;
const SIZE = 1.12;
const pose = (geometry) => geometry.scale(SIZE, SIZE, SIZE).rotateY(TURN);

export const KNIGHT_BODY = pose(mergeGeometries([
  // pescoço e peito
  loft([
    [.0, .26, .26, .24], [.0, .42, .255, .21], [-.03, .58, .225, .165], [-.05, .74, .19, .135],
    [-.02, .9, .155, .115], [.04, 1.0, .1, .085], [.07, 1.035, .02, .02],
  ], 28),
  // cabeça, da nuca ao focinho
  loft([
    [-.05, 1.0, .02, .02], [-.01, .985, .1, .085], [.09, .935, .135, .112], [.2, .85, .115, .095],
    [.31, .755, .085, .072], [.39, .685, .08, .07], [.435, .645, .055, .05], [.455, .628, .015, .015],
  ], 28),
  // crina
  loft([
    [.1, 1.075, .015, .012], [.02, 1.07, .055, .032], [-.1, 1.0, .07, .036], [-.19, .86, .07, .036],
    [-.225, .7, .07, .036], [-.235, .54, .065, .034], [-.23, .42, .02, .015],
  ], 28),
  // orelhas
  ...bothSides((s) => placed(new THREE.ConeGeometry(.042, .17, 14), [.03, 1.1, s * .062], [s * .2, 0, -.12], [1, 1, .7])),
  // bochechas
  ...bothSides((s) => placed(new THREE.SphereGeometry(.105, 20, 14), [.11, .885, s * .055], [0, 0, -.7], [1.05, .95, .62])),
]));

export const KNIGHT_DETAILS = pose(mergeGeometries([
  ...bothSides((s) => placed(new THREE.SphereGeometry(.021, 12, 8), [.165, .935, s * .092], [0, 0, 0], [1, 1, .6])),
  ...bothSides((s) => placed(new THREE.SphereGeometry(.013, 10, 8), [.42, .69, s * .045], [0, 0, -.7], [1.4, 1, .8])),
]));
