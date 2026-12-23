export const CAMERA_FOV = 34;

const TARGET = [0, 0, -0.45];
const TILT = Math.atan2(7.6, 11.25);
const BACK = [0, Math.sin(TILT), Math.cos(TILT)]; // do alvo para a câmera
const UP = [0, Math.cos(TILT), -Math.sin(TILT)];
// Extremos que precisam caber na tela: borda da frente e topo das peças do fundo (com folga).
const LIMITS = [[4.6, -0.35, 4.6], [4.6, 1.3, -4.6]];

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Menor distância em que todos os extremos ficam dentro do campo de visão vertical e horizontal.
export function getPlayerCamera(aspect) {
  const tanV = Math.tan((CAMERA_FOV * Math.PI) / 360);
  const distance = Math.max(...LIMITS.map((limit) => {
    const p = limit.map((value, axis) => value - TARGET[axis]);
    return dot(p, BACK) + Math.max(Math.abs(dot(p, UP)) / tanV, Math.abs(p[0]) / (tanV * aspect));
  }));

  return { position: TARGET.map((value, axis) => value + BACK[axis] * distance), target: TARGET };
}

export function getBoardRotation(cor) {
  return cor === 'preto' ? Math.PI : 0;
}
