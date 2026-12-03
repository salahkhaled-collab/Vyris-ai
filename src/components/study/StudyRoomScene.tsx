"use client";

// The 3D study room. Loaded only on /study/room (next/dynamic, no SSR), so
// three.js never ships with the rest of the app.
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import type { RoomDesk } from "@/lib/study-room";

// App colours: ink (walls), panel-2 (floor), ink-text (desk legs).
const WALL = "#efe9e0";
const FLOOR = "#ece6dc";
const DESK_TOP = "#d9cbb6";
const DESK_LEG = "#1e1a15";
const DESK_Y = 0.75;

function Desk({ desk, selectedId, onSelect }: { desk: RoomDesk; selectedId: string | null; onSelect: (id: string) => void }) {
  const legs: [number, number][] = [[-1.1, -0.5], [1.1, -0.5], [-1.1, 0.5], [1.1, 0.5]];
  return (
    <group position={[desk.x, 0, desk.z]}>
      <mesh position={[0, DESK_Y, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.4, 0.08, 1.2]} />
        <meshStandardMaterial color={DESK_TOP} />
      </mesh>
      {legs.map(([x, z], i) => (
        <mesh key={i} position={[x, DESK_Y / 2, z]} castShadow>
          <boxGeometry args={[0.07, DESK_Y, 0.07]} />
          <meshStandardMaterial color={DESK_LEG} />
        </mesh>
      ))}
      {desk.books.map((b, k) => {
        const selected = b.id === selectedId;
        return (
          <mesh
            key={b.id}
            position={[0, DESK_Y + 0.04 + b.y, 0]}
            rotation={[0, ((k % 3) - 1) * 0.12, 0]}
            castShadow
            onClick={(e) => {
              e.stopPropagation();
              onSelect(b.id);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              document.body.style.cursor = "";
            }}
          >
            <boxGeometry args={[0.75, 0.11, 0.55]} />
            <meshStandardMaterial color={b.color} emissive={selected ? b.color : "#000000"} emissiveIntensity={selected ? 0.6 : 0} />
          </mesh>
        );
      })}
      <Html position={[0, DESK_Y + 0.35 + desk.books.length * 0.12, 0]} center distanceFactor={9} zIndexRange={[10, 0]}>
        <div dir="auto" className="whitespace-nowrap rounded-lg border border-line bg-panel px-2 py-1 text-xs font-medium text-ink-text shadow-sm select-none">
          {desk.label}
          {desk.hidden > 0 && <span className="text-muted"> +{desk.hidden}</span>}
        </div>
      </Html>
    </group>
  );
}

export default function StudyRoomScene({
  desks,
  selectedId,
  onSelect,
}: {
  desks: RoomDesk[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const backZ = Math.min(0, ...desks.map((d) => d.z));
  const centerZ = backZ / 2;
  // Narrow screens (phones) need the camera further back to fit a row of 3 desks.
  const far = typeof window !== "undefined" && window.innerWidth < 900 ? 1.8 : 1;
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [0, 6.5 * far, 9.5 * far + centerZ], fov: 45 }}
      onPointerMissed={() => onSelect(null)}
    >
      <color attach="background" args={[WALL]} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[5, 9, 6]} intensity={1.1} castShadow shadow-mapSize-width={1024} shadow-mapSize-height={1024} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color={FLOOR} />
      </mesh>
      <mesh position={[0, 4, backZ - 2.5]} receiveShadow>
        <planeGeometry args={[40, 8]} />
        <meshStandardMaterial color={WALL} />
      </mesh>
      {desks.map((d) => (
        <Desk key={d.id} desk={d} selectedId={selectedId} onSelect={onSelect} />
      ))}
      <OrbitControls
        target={[0, DESK_Y, centerZ]}
        enablePan={false}
        minDistance={4}
        maxDistance={24}
        minPolarAngle={0.35}
        maxPolarAngle={Math.PI / 2.3}
      />
    </Canvas>
  );
}
