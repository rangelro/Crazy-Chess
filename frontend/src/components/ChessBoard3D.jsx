import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KNIGHT_DETAILS } from '../game3d/cavalo';
import { squareToPosition } from '../game3d/coordinates';
import { BISHOP_SLIT, PIECE_BODY } from '../game3d/formas';
import { createFrameTexture, createGrainTexture, FRAME_GEOMETRY, FRAME_HEIGHT, SQUARE_GEOMETRIES } from '../game3d/moldura';
import { RASTRO_VAZIO, rastrearPecas } from '../game3d/pecas';
import { CAMERA_FOV, getBoardRotation, getPlayerCamera } from '../game3d/view';
import { CARTAS } from './IlustracaoCarta';
import styles from './ChessBoard3D.module.css';

const SQUARE_TOP = .06;
const MOVE_SECONDS = .38;
const FRAME_TOP = .045; // pouco abaixo das casas, que cobrem o miolo da moldura

// Desenha em dobro e reduz, o que alisa as bordas mesmo em monitores comuns.
// Cabe em placas integradas porque a cena só é redesenhada quando algo muda (frameloop="demand").
const PIXEL_RATIO = 2;

const squareKey = (linha, coluna) => `${linha}-${coluna}`;
function Camera() {
  const camera = useThree((state) => state.camera);
  const aspect = useThree((state) => state.size.width / state.size.height);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const { position, target } = getPlayerCamera(aspect);
    camera.position.set(...position);
    camera.lookAt(...target);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, aspect, invalidate]);

  return null;
}

// Reflexos do ambiente: sem eles o verniz das peças pretas não tem o que refletir e elas viram silhuetas.
function Reflections() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const invalidate = useThree((state) => state.invalidate);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, .04);
    scene.environment = target.texture;
    scene.environmentIntensity = .4;
    invalidate();

    return () => {
      scene.environment = null;
      target.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, invalidate]);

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

function PieceShape({ tipo, color, dark }) {
  return (
    <>
      <mesh geometry={PIECE_BODY[tipo]} castShadow receiveShadow>
        <Surface color={color} dark={dark} />
      </mesh>
      {tipo === 'cavalo' && (
        <mesh geometry={KNIGHT_DETAILS}>
          <meshStandardMaterial color={dark ? '#c5a66f' : '#372d21'} roughness={.4} />
        </mesh>
      )}
      {tipo === 'bispo' && (
        <mesh geometry={BISHOP_SLIT}>
          <meshStandardMaterial color={dark ? '#080b0e' : '#675841'} roughness={.8} />
        </mesh>
      )}
    </>
  );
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

  useFrame(({ invalidate }, elapsed) => {
    if (reducedMotion || !ring.current || time.current >= .5) return;
    time.current += Math.min(elapsed, .05);
    ring.current.scale.setScalar(1 + (1 - THREE.MathUtils.smoothstep(time.current, 0, .5)) * 1.4);
    invalidate();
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

function Piece({ peca, capturada, onClick }) {
  const ref = useRef();
  const [x, , z] = squareToPosition(peca.linha, peca.coluna);
  const [initial] = useState([x, SQUARE_TOP, z]); // só a posição de entrada; depois quem move é o useFrame
  const move = useRef({ from: initial, x, z, time: 1 });
  const fade = useRef(0);
  const [reducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => invalidate(), [invalidate, x, z, capturada]); // acorda a cena para animar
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
      invalidate();
    }

    if (capturada && group.visible) {
      // encolhe enquanto a peça que capturou chega à casa
      fade.current = reducedMotion ? 1 : fade.current + delta / MOVE_SECONDS;
      group.scale.setScalar(1 - THREE.MathUtils.smoothstep(fade.current, .4, 1));
      group.visible = fade.current < 1;
      invalidate();
    }
  });

  return (
    <group ref={ref} position={initial} onClick={onClick}>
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

function BoardSquare({ linha, coluna, grain, selected, destination, disabled, onSquareClick }) {
  const [x, , z] = squareToPosition(linha, coluna);
  const color = (linha + coluna) % 2 === 0 ? '#c8b28e' : '#5b4030';

  return (
    <group position={[x, 0, z]}>
      <mesh
        geometry={SQUARE_GEOMETRIES[linha * 8 + coluna]}
        receiveShadow
        onClick={(event) => {
          event.stopPropagation();
          if (!disabled) onSquareClick(linha, coluna);
        }}
      >
        <meshStandardMaterial color={color} map={grain} roughness={.45} />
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
  const grain = useMemo(createGrainTexture, []);
  useEffect(() => () => grain.dispose(), [grain]);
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
            grain={grain}
            selected={casaSelecionada?.linha === linha && casaSelecionada?.coluna === coluna}
            destination={destinationSet.has(squareKey(linha, coluna))}
            disabled={disabled}
            onSquareClick={onSquareClick}
          />
        )))}
        {[...pecas, ...capturadas].map((peca, index) => (
          <Piece
            key={peca.id}
            peca={peca}
            capturada={index >= pecas.length}
            // sem isto, clicar no alto de uma peça escolhe a casa de trás
            onClick={index >= pecas.length ? undefined : (event) => {
              event.stopPropagation();
              if (!disabled) onSquareClick(peca.linha, peca.coluna);
            }}
          />
        ))}
      </group>
    </>
  );
}

// O construtor existe mesmo quando a placa ou o navegador bloqueiam o WebGL; só criar um contexto confirma.
function temWebGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

class Protecao extends Component {
  state = { falhou: false };

  static getDerivedStateFromError() { return { falhou: true }; }

  componentDidCatch(erro) {
    console.error('Tabuleiro 3D indisponível:', erro);
    this.props.onFalha();
  }

  render() { return this.state.falhou ? null : this.props.children; }
}

export default function ChessBoard3D(props) {
  const [unavailable, setUnavailable] = useState(() => !temWebGL());
  const [versao, setVersao] = useState(0); // recria a cena se a placa perder e devolver o contexto
  const falhar = useCallback(() => setUnavailable(true), []);

  useEffect(() => {
    if (unavailable) props.onFallback?.();
  }, [unavailable, props.onFallback]);

  if (unavailable) return null;

  return (
    <div className={styles.scene} aria-label="Tabuleiro de xadrez 3D">
      <Protecao onFalha={falhar}>
      <Canvas
        key={versao}
        shadows="percentage"
        dpr={PIXEL_RATIO}
        frameloop="demand"
        camera={{ fov: CAMERA_FOV, near: .1, far: 60 }}
        onCreated={({ gl }) => gl.domElement.addEventListener('webglcontextrestored', () => setVersao((v) => v + 1))}
      >
        <Reflections />
        {/* luz principal, lateral, para as sombras darem volume */}
        <directionalLight
          position={[-6, 9, 4.5]}
          intensity={2}
          color="#ffeed2"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-radius={2.5}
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
      </Protecao>
    </div>
  );
}
