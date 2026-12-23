'use client';

import { Canvas, useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { Group } from 'three';

// One block per stage: plan, assign, execute, review.
const nodes: [number, number, number][] = [[-3, -0.9, 0], [-1, -0.3, 0.5], [1, 0.3, 0], [3, 0.9, 0.5]];
const line = new Float32Array(nodes.slice(1).flatMap((n, i) => [...nodes[i]!, ...n]));

function Nodes() {
  const group = useRef<Group>(null);
  useFrame(({ pointer }) => {
    if (!group.current) return;
    group.current.rotation.y += (pointer.x * 0.3 - group.current.rotation.y) * 0.05;
    group.current.rotation.x += (-pointer.y * 0.2 - group.current.rotation.x) * 0.05;
  });
  return (
    <group ref={group}>
      <lineSegments>
        <bufferGeometry><bufferAttribute attach="attributes-position" args={[line, 3]} /></bufferGeometry>
        <lineBasicMaterial color="#a78bfa" />
      </lineSegments>
      {nodes.map((p, i) => (
        <mesh key={i} position={p} rotation={[0.4, 0.6, 0]}>
          <boxGeometry args={[0.9, 0.9, 0.9]} />
          <meshStandardMaterial color={i === 3 ? '#b6ff3b' : '#3a4155'} />
        </mesh>
      ))}
    </group>
  );
}

export default function WorkflowScene() {
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 7], fov: 45 }} aria-hidden>
      <ambientLight intensity={1.4} />
      <directionalLight position={[2, 4, 5]} intensity={2} />
      <Nodes />
    </Canvas>
  );
}
