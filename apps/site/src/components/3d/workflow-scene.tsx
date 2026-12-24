'use client';

import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CanvasTexture, PMREMGenerator, SRGBColorSpace, type Group } from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const stages = ['Plan', 'Assign', 'Execute', 'Review'];
const x = (i: number) => (i - 1.5) * 1.45;

function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = env.texture;
    scene.environmentIntensity = 0.2;
    return () => {
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return null;
}

/** A solid bevelled slab with its label printed on the front face. */
function Slab({
  size,
  color,
  ink,
  lines = [],
}: {
  size: [number, number, number];
  color: string;
  ink: string;
  lines?: string[];
}) {
  const [w, h, d] = size;
  const label = lines.join('|');
  const geometry = useMemo(
    () => new RoundedBoxGeometry(w, h, d, 4, Math.min(0.07, d / 2)),
    [w, h, d],
  );
  const map = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = Math.round((512 * h) / w);
    const g = c.getContext('2d')!;
    g.fillStyle = ink;
    label.split('|').forEach((text, i) => {
      g.font = `${i ? 500 : 800} ${i ? 46 : 60}px system-ui`;
      g.fillText(text, 36, 80 + i * 72);
    });
    const texture = new CanvasTexture(c);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }, [w, h, ink, label]);
  return (
    <group>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshPhysicalMaterial color={color} roughness={0.6} metalness={0.05} clearcoat={0.15} />
      </mesh>
      <mesh position-z={d / 2 + 0.002}>
        <planeGeometry args={[w, h]} />
        <meshBasicMaterial map={map} transparent toneMapped={false} />
      </mesh>
    </group>
  );
}

function Board({ light, still }: { light: boolean; still: boolean }) {
  const board = useRef<Group>(null);
  const card = useRef<Group>(null);
  const ink = light ? '#11150f' : '#f4f6fa';
  const face = light ? '#ffffff' : '#2b3142';
  useFrame(({ clock, pointer }) => {
    const b = board.current,
      c = card.current;
    if (!b || !c) return;
    b.rotation.y += (-0.28 + pointer.x * 0.35 - b.rotation.y) * 0.06;
    b.rotation.x += (-0.2 - pointer.y * 0.2 - b.rotation.x) * 0.06;
    // One task card lifts and travels stage by stage.
    const time = still ? 2.9 : clock.elapsedTime / 2;
    const step = Math.floor(time) % 4;
    const move = Math.min(1, Math.max(0, (time % 1) * 2.5 - 1.5));
    const ease = move * move * (3 - 2 * move);
    const to = (step + 1) % 4;
    c.position.set(
      x(step) + (x(to) - x(step)) * ease,
      -0.35,
      0.42 + Math.sin(ease * Math.PI) * 0.9,
    );
    c.rotation.z = Math.sin(ease * Math.PI) * (to > step ? -0.12 : 0.12);
  });
  return (
    <group ref={board} rotation={[-0.2, -0.28, 0]}>
      <group position-z={-0.15}>
        <Slab size={[6.1, 3.7, 0.2]} color={light ? '#dde0d5' : '#161a24'} ink={ink} />
      </group>
      {stages.map((name, i) => (
        <group key={name} position={[x(i), 0, 0.05]}>
          <group position-y={1.4}>
            <Slab size={[1.3, 0.45, 0.14]} color={face} ink={ink} lines={[name]} />
          </group>
          <group position-y={0.55}>
            <Slab
              size={[1.3, 0.8, 0.16]}
              color={face}
              ink={ink}
              lines={[
                ['Scope', 'Owner', 'Build', 'Sign-off'][i]!,
                ['Sprint 14', 'Ravi', 'In progress', 'Meera'][i]!,
              ]}
            />
          </group>
        </group>
      ))}
      <group ref={card}>
        <Slab
          size={[1.34, 0.85, 0.2]}
          color={light ? '#79d900' : '#b6ff3b'}
          ink="#0b0d12"
          lines={['Invite link', 'Asha']}
        />
      </group>
    </group>
  );
}

export default function WorkflowScene({ light, still }: { light: boolean; still: boolean }) {
  return (
    <Canvas
      flat
      shadows="soft"
      dpr={[1, 1.75]}
      camera={{ position: [0, 0, 7.6], fov: 42 }}
      frameloop={still ? 'demand' : 'always'}
      aria-hidden
    >
      <Studio />
      <ambientLight intensity={0.5} />
      <directionalLight
        position={[-3, 4, 6]}
        intensity={1.8}
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0005}
      />
      <pointLight position={[4, -2, 2]} color="#a78bfa" intensity={12} />
      <Board light={light} still={still} />
    </Canvas>
  );
}
