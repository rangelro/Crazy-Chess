import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { CAMERA_FOV, getBoardRotation, getPlayerCamera } from './view';

describe('getPlayerCamera', () => {
  it('alinha a câmera ao centro das fileiras, sem ângulo diagonal', () => {
    const { position, target } = getPlayerCamera(1.28);

    expect(position[0]).toBe(0);
    expect(target).toEqual([0, 0, -0.45]);
  });

  it.each([0.6, 1.08, 1.28, 2])('mantém os cantos da moldura visíveis na proporção %s', (aspect) => {
    const { position, target } = getPlayerCamera(aspect);
    const camera = new PerspectiveCamera(CAMERA_FOV, aspect, 0.1, 60);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateMatrixWorld();

    [[-4.48, 0, 4.48], [4.48, 0, 4.48], [-4, 1.2, -4], [4, 1.2, -4]].forEach((corner) => {
      const { x, y } = new Vector3(...corner).project(camera);
      expect(Math.abs(x)).toBeLessThan(1);
      expect(Math.abs(y)).toBeLessThan(1);
    });
  });
});

describe('getBoardRotation', () => {
  it('mantém a perspectiva das peças brancas', () => {
    expect(getBoardRotation('branco')).toBe(0);
  });

  it('gira o tabuleiro em 180 graus para as peças pretas', () => {
    expect(getBoardRotation('preto')).toBe(Math.PI);
  });
});
