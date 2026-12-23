import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KNIGHT_BODY, KNIGHT_DETAILS } from '../game3d/cavalo';
import { squareToPosition } from '../game3d/coordinates';
import { createFrameTexture, FRAME_GEOMETRY, FRAME_HEIGHT } from '../game3d/moldura';
import { RASTRO_VAZIO, rastrearPecas } from '../game3d/pecas';
import { CAMERA_FOV, getBoardRotation, getPlayerCamera } from '../game3d/view';
import { CARTAS } from './IlustracaoCarta';
import styles from './ChessBoard3D.module.css';

const SQUARE_TOP = .06;
const MOVE_SECONDS = .38;
const FRAME_TOP = .045; // pouco abaixo das casas, que cobrem o miolo da moldura
const KNIGHT_TURN = Math.PI * .1; // quase de perfil para quem joga, que é como se reconhece um cavalo

const squareKey = (linha, coluna) => `${linha}-${coluna}`;
const profile = (points) => points.map(([radius, height]) => new THREE.Vector2(radius, height));

const PAWN_PROFILE = profile([
  [0, 0], [.32, 0], [.4, .055], [.41, .12], [.34, .19], [.29, .22],
  [.25, .3], [.19, .42], [.16, .57], [.2, .64], [0, .64],
]);
const ROOK_PROFILE = profile([
  [0, 0], [.34, 0], [.43, .06], [.44, .13], [.35, .2], [.29, .25],
  [.24, .38], [.23, .61], [.3, .69], [.34, .73], [0, .73],
]);
const BISHOP_PROFILE = profile([
  [0, 0], [.35, 0], [.43, .06], [.44, .13], [.35, .2], [.28, .25],
  [.22, .42], [.17, .67], [.25, .76], [.25, .81], [0, .81],
]);
const QUEEN_PROFILE = profile([
  [0, 0], [.37, 0], [.45, .065], [.46, .14], [.36, .21], [.3, .25],
  [.24, .45], [.19, .72], [.29, .82], [.31, .9], [.24, .94], [0, .94],
]);
const KING_PROFILE = profile([
  [0, 0], [.38, 0], [.46, .065], [.47, .14], [.37, .21], [.3, .26],
  [.25, .48], [.2, .79], [.29, .89], [.27, .98], [0, .98],
]);
const KNIGHT_BASE_PROFILE = profile([
  [0, 0], [.36, 0], [.44, .06], [.45, .13], [.36, .2], [.29, .25],
  [.24, .39], [0, .43],
]);

function Camera() {
  const camera = useThree((state) => state.camera);
  const aspect = useThree((state) => state.size.width / state.size.height);

  useEffect(() => {
    const { position, target } = getPlayerCamera(aspect);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateProjectionMatrix();
  }, [camera, aspect]);

  return null;
}

// Reflexos do ambiente: sem eles o verniz das peças pretas não tem o que refletir e elas viram silhuetas.
function Reflections() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, .04);
    scene.environment = target.texture;
    scene.environmentIntensity = .4;

    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  return null;
}

function Surface({ color, dark = false }) {
  return (
    <meshPhysicalMaterial
      color={color}
      metalness={dark ? .12 : .08}
      roughness={dark ? .3 : .34}
      clearcoat={dark ? .72 : .48}
      clearcoatRoughness={.22}
    />
  );
}

function TurnedBody({ points, color, dark }) {
  return (
    <mesh castShadow receiveShadow>
      <latheGeometry args={[points, 48]} />
      <Surface color={color} dark={dark} />
    </mesh>
  );
}

function Pawn({ color, dark }) {
  return (
    <>
      <TurnedBody points={PAWN_PROFILE} color={color} dark={dark} />
      <mesh position={[0, .78, 0]} castShadow receiveShadow>
        <sphereGeometry args={[.22, 32, 24]} />
        <Surface color={color} dark={dark} />
      </mesh>
    </>
  );
}

function Rook({ color, dark }) {
  return (
    <>
      <TurnedBody points={ROOK_PROFILE} color={color} dark={dark} />
      <mesh position={[0, .79, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[.35, .35, .18, 32]} />
        <Surface color={color} dark={dark} />
      </mesh>
      {[0, Math.PI / 2, Math.PI, Math.PI * 1.5].map((angle) => (
        <mesh
          key={angle}
          position={[Math.sin(angle) * .25, .93, Math.cos(angle) * .25]}
          rotation={[0, angle, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[.2, .2, .16]} />
          <Surface color={color} dark={dark} />
        </mesh>
      ))}
    </>
  );
}

function Knight({ color, dark }) {
  return (
    <>
      <TurnedBody points={KNIGHT_BASE_PROFILE} color={color} dark={dark} />
      <group rotation={[0, KNIGHT_TURN, 0]} scale={1.12}>
        <mesh geometry={KNIGHT_BODY} castShadow receiveShadow>
          <Surface color={color} dark={dark} />
        </mesh>
        <mesh geometry={KNIGHT_DETAILS}>
          <meshStandardMaterial color={dark ? '#c5a66f' : '#372d21'} roughness={.4} />
        </mesh>
      </group>
    </>
  );
}

function Bishop({ color, dark }) {
  return (
    <>
      <TurnedBody points={BISHOP_PROFILE} color={color} dark={dark} />
      <mesh position={[0, .98, 0]} scale={[.82, 1.15, .82]} castShadow receiveShadow>
        <sphereGeometry args={[.23, 32, 24]} />
        <Surface color={color} dark={dark} />
      </mesh>
      <mesh position={[.045, 1.015, .19]} rotation={[0, 0, -.55]}>
        <boxGeometry args={[.055, .32, .035]} />
        <meshStandardMaterial color={dark ? '#080b0e' : '#675841'} roughness={.8} />
      </mesh>
      <mesh position={[0, 1.25, 0]} castShadow receiveShadow>
        <sphereGeometry args={[.065, 18, 12]} />
        <Surface color={color} dark={dark} />
      </mesh>
    </>
  );
}

function Queen({ color, dark }) {
  return (
    <>
      <TurnedBody points={QUEEN_PROFILE} color={color} dark={dark} />
      {Array.from({ length: 8 }, (_, index) => {
        const angle = index * Math.PI / 4;
        return (
          <mesh key={angle} position={[Math.sin(angle) * .24, 1.06, Math.cos(angle) * .24]} castShadow receiveShadow>
            <sphereGeometry args={[.075, 16, 12]} />
            <Surface color={color} dark={dark} />
          </mesh>
        );
      })}
      <mesh position={[0, 1.1, 0]} castShadow receiveShadow>
        <sphereGeometry args={[.1, 20, 14]} />
        <Surface color={color} dark={dark} />
      </mesh>
    </>
  );
}

function King({ color, dark }) {
  return (
    <>
      <TurnedBody points={KING_PROFILE} color={color} dark={dark} />
      <mesh position={[0, 1.12, 0]} castShadow receiveShadow>
        <sphereGeometry args={[.13, 24, 16]} />
        <Surface color={color} dark={dark} />
      </mesh>
      <mesh position={[0, 1.37, 0]} castShadow receiveShadow>
        <boxGeometry args={[.095, .38, .105]} />
        <Surface color={color} dark={dark} />
      </mesh>
      <mesh position={[0, 1.42, 0]} castShadow receiveShadow>
        <boxGeometry args={[.32, .095, .105]} />
        <Surface color={color} dark={dark} />
      </mesh>
    </>
  );
}

function PieceShape({ tipo, color, dark }) {
  if (tipo === 'torre') return <Rook color={color} dark={dark} />;
  if (tipo === 'cavalo') return <Knight color={color} dark={dark} />;
  if (tipo === 'bispo') return <Bishop color={color} dark={dark} />;
  if (tipo === 'rainha') return <Queen color={color} dark={dark} />;
  if (tipo === 'rei') return <King color={color} dark={dark} />;
  return <Pawn color={color} dark={dark} />;
}

const POWER_COLOR = '#8fc7ff';
const PIECE_TOP = { peao: 1, torre: 1.03, cavalo: 1.3, bispo: 1.32, rainha: 1.2, rei: 1.56 };
const powerTextures = new Map();

function getPowerTexture(id) {
  if (!powerTextures.has(id)) {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.beginPath();
    ctx.arc(64, 64, 57, 0, Math.PI * 2);
    ctx.fillStyle = '#0f1c2a';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = POWER_COLOR;
    ctx.stroke();
    ctx.fillStyle = '#e4f2ff';
    ctx.font = '700 78px "Segoe UI Symbol", "DejaVu Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(CARTAS[id]?.poder ?? '★', 64, 68);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    powerTextures.set(id, texture);
  }
  return powerTextures.get(id);
}

// Anel na base e selo sobre a peça que recebeu uma carta; somem quando ela gasta o poder.
function Powers({ peca, reducedMotion }) {
  const ring = useRef();
  const time = useRef(0);

  useFrame((_, elapsed) => {
    if (reducedMotion || !ring.current) return;
    time.current += Math.min(elapsed, .05);
    const arriving = 1 - THREE.MathUtils.smoothstep(time.current, 0, .5);
    ring.current.scale.setScalar(1 + arriving * 1.4);
    ring.current.material.opacity = .75 + Math.sin(time.current * 3) * .2;
  });

  return (
    <>
      <mesh ref={ring} position={[0, .012, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[.38, .47, 48]} />
        <meshBasicMaterial color={POWER_COLOR} transparent opacity={.9} toneMapped={false} />
      </mesh>
      {peca.modificadores.map((id, index) => (
        <sprite
          key={id}
          position={[(index - (peca.modificadores.length - 1) / 2) * .4, PIECE_TOP[peca.tipo] * .8 + .24, 0]}
          scale={.36}
        >
          <spriteMaterial map={getPowerTexture(id)} toneMapped={false} />
        </sprite>
      ))}
    </>
  );
}

function Piece({ peca, capturada }) {
  const ref = useRef();
  const [x, , z] = squareToPosition(peca.linha, peca.coluna);
  const [initial] = useState([x, SQUARE_TOP, z]); // só a posição de entrada; depois quem move é o useFrame
  const move = useRef({ from: initial, x, z, time: 1 });
  const fade = useRef(0);
  const [reducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const dark = peca.cor === 'preto';
  const color = dark ? '#2c333c' : '#d3bf98';

  useFrame((_, elapsed) => {
    const group = ref.current;
    if (!group) return;
    const delta = Math.min(elapsed, .05); // um quadro lento não pode engolir a animação inteira

    const current = move.current;
    if (current.x !== x || current.z !== z) {
      Object.assign(current, { from: group.position.toArray(), x, z, time: 0 });
    }
    if (current.time < 1) {
      current.time = reducedMotion ? 1 : Math.min(1, current.time + delta / MOVE_SECONDS);
      const eased = THREE.MathUtils.smoothstep(current.time, 0, 1);
      const lift = peca.tipo === 'cavalo' ? 1.3 : .3;
      group.position.set(
        THREE.MathUtils.lerp(current.from[0], x, eased),
        SQUARE_TOP + Math.sin(eased * Math.PI) * lift,
        THREE.MathUtils.lerp(current.from[2], z, eased),
      );
      if (current.time === 1) group.position.y = SQUARE_TOP;
    }

    if (capturada && group.visible) {
      // encolhe enquanto a peça que capturou chega à casa
      fade.current = reducedMotion ? 1 : fade.current + delta / MOVE_SECONDS;
      group.scale.setScalar(1 - THREE.MathUtils.smoothstep(fade.current, .4, 1));
      group.visible = fade.current < 1;
    }
  });

  return (
    <group ref={ref} position={initial}>
      <group rotation={[0, dark ? Math.PI : 0, 0]} scale={.8}>
        <PieceShape tipo={peca.tipo} color={color} dark={dark} />
      </group>
      {!capturada && peca.modificadores.length > 0 && <Powers peca={peca} reducedMotion={reducedMotion} />}
    </group>
  );
}

function Frame({ jogadorCor }) {
  const texture = useMemo(() => createFrameTexture(jogadorCor), [jogadorCor]);
  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh geometry={FRAME_GEOMETRY} position={[0, FRAME_TOP - FRAME_HEIGHT / 2, 0]} receiveShadow castShadow>
      {[0, 1, 2, 3, 4, 5].map((face) => (
        <meshStandardMaterial
          key={face}
          attach={`material-${face}`}
          color={face === 2 ? '#ffffff' : '#3a281e'}
          map={face === 2 ? texture : null}
          roughness={.5}
        />
      ))}
    </mesh>
  );
}

function BoardSquare({ linha, coluna, selected, destination, disabled, onSquareClick }) {
  const [x, , z] = squareToPosition(linha, coluna);
  const color = (linha + coluna) % 2 === 0 ? '#c8b28e' : '#5b4030';

  return (
    <group position={[x, 0, z]}>
      <mesh
        receiveShadow
        onClick={(event) => {
          event.stopPropagation();
          if (!disabled) onSquareClick(linha, coluna);
        }}
      >
        <boxGeometry args={[1, .12, 1]} />
        <meshStandardMaterial color={color} roughness={.62} metalness={.02} />
      </mesh>
      {(selected || destination) && (
        <mesh position={[0, .068, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[selected ? .27 : .1, selected ? .42 : .19, 40]} />
          <meshBasicMaterial
            color={selected ? '#e2bd72' : '#79bd90'}
            transparent
            opacity={destination ? .82 : .96}
            toneMapped={false}
          />
        </mesh>
      )}
    </group>
  );
}

function Scene({ tabuleiro, jogadorCor, casaSelecionada, movimentosPermitidos, onSquareClick, disabled }) {
  const destinationSet = useMemo(
    () => new Set(movimentosPermitidos.map(({ linha, coluna }) => squareKey(linha, coluna))),
    [movimentosPermitidos],
  );
  const rastro = useRef(RASTRO_VAZIO);
  if (rastro.current.tabuleiro !== tabuleiro) rastro.current = rastrearPecas(rastro.current, tabuleiro);
  const { pecas, capturadas } = rastro.current;

  return (
    <>
      <mesh position={[0, FRAME_TOP - FRAME_HEIGHT, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[30, 30]} />
        <shadowMaterial opacity={.45} />
      </mesh>
      <group rotation={[0, getBoardRotation(jogadorCor), 0]}>
        <Frame jogadorCor={jogadorCor} />
        {Array.from({ length: 8 }, (_, linha) => Array.from({ length: 8 }, (_, coluna) => (
          <BoardSquare
            key={squareKey(linha, coluna)}
            linha={linha}
            coluna={coluna}
            selected={casaSelecionada?.linha === linha && casaSelecionada?.coluna === coluna}
            destination={destinationSet.has(squareKey(linha, coluna))}
            disabled={disabled}
            onSquareClick={onSquareClick}
          />
        )))}
        {[...pecas, ...capturadas].map((peca, index) => (
          <Piece key={peca.id} peca={peca} capturada={index >= pecas.length} />
        ))}
      </group>
    </>
  );
}

export default function ChessBoard3D(props) {
  const [unavailable, setUnavailable] = useState(() => typeof window === 'undefined' || !window.WebGLRenderingContext);

  useEffect(() => {
    if (unavailable) props.onFallback?.();
  }, [unavailable, props.onFallback]);

  if (unavailable) return null;

  return (
    <div className={styles.scene} aria-label="Tabuleiro de xadrez 3D">
      <Canvas
        shadows="percentage"
        dpr={[1, 1.75]}
        camera={{ fov: CAMERA_FOV, near: .1, far: 60 }}
        onError={() => setUnavailable(true)}
      >
        <Reflections />
        {/* luz principal, lateral, para as sombras darem volume */}
        <directionalLight
          position={[-6, 9, 4.5]}
          intensity={2}
          color="#ffeed2"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-7}
          shadow-camera-right={7}
          shadow-camera-top={7}
          shadow-camera-bottom={-7}
          shadow-normalBias={.03}
        />
        {/* contorno, separa as peças do fundo */}
        <directionalLight position={[5, 5, -9]} intensity={.9} color="#b9cde0" />
        <Camera />
        <Scene {...props} />
      </Canvas>
    </div>
  );
}
