"use client";

// 3D view of one project's work (ADR 0002, phase 1). Loaded with next/dynamic
// (no SSR) so three.js ships only to this page. Cards are real tasks, files and docs;
// this component only draws them and reports clicks and moves.
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html, Line, MapControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { columnHeaders } from "@/lib/spaces/layout";

// App colours: ink (floor), panel (cards), ink-text, brass (selection), signal.
const FLOOR = "#f5f2ed";
const CARD = "#ffffff";
const SELECT = "#6e2f3a";
const CARD_W = 3;
const CARD_D = 1.15;

export interface CanvasCard {
  key: string;
  x: number;
  y: number;
  title: string;
  subtitle: string;
  color: string;
  done?: boolean;
}

const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

/** A connection line between two cards (by key). */
export interface CanvasLink {
  id: string;
  a: string;
  b: string;
}

function Card({
  card,
  selected,
  onSelect,
  onMove,
  setDragging,
}: {
  card: CanvasCard;
  selected: boolean;
  onSelect: (key: string) => void;
  onMove: (key: string, x: number, y: number) => void;
  setDragging: (on: boolean) => void;
}) {
  const [pos, setPos] = useState<[number, number]>([card.x, card.y]);
  const drag = useRef<{ dx: number; dz: number; moved: boolean } | null>(null);
  useEffect(() => setPos([card.x, card.y]), [card.x, card.y]);

  const hit = (e: ThreeEvent<PointerEvent>) => e.ray.intersectPlane(floorPlane, new THREE.Vector3());

  return (
    <group position={[pos[0], 0, pos[1]]}>
      <RoundedBox
        args={[CARD_W, 0.08, CARD_D]}
        radius={0.04}
        position={[0, 0.06, 0]}
        castShadow
        receiveShadow
        onPointerDown={(e) => {
          e.stopPropagation();
          const p = hit(e);
          if (!p) return;
          (e.target as Element).setPointerCapture?.(e.pointerId);
          drag.current = { dx: pos[0] - p.x, dz: pos[1] - p.z, moved: false };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const p = hit(e);
          if (!p) return;
          drag.current.moved = true;
          setPos([p.x + drag.current.dx, p.z + drag.current.dz]);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          const d = drag.current;
          drag.current = null;
          setDragging(false);
          if (d?.moved) onMove(card.key, pos[0], pos[1]);
          else onSelect(card.key);
        }}
        onPointerOver={() => (document.body.style.cursor = "grab")}
        onPointerOut={() => (document.body.style.cursor = "")}
      >
        <meshStandardMaterial color={CARD} emissive={selected ? SELECT : "#000000"} emissiveIntensity={selected ? 0.12 : 0} />
      </RoundedBox>
      {/* Status strip on the card's left edge. */}
      <mesh position={[-CARD_W / 2 + 0.06, 0.11, 0]}>
        <boxGeometry args={[0.07, 0.02, CARD_D - 0.16]} />
        <meshStandardMaterial color={card.color} />
      </mesh>
      {selected && (
        <mesh position={[0, 0.005, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[CARD_W + 0.18, CARD_D + 0.18]} />
          <meshBasicMaterial color={SELECT} transparent opacity={0.35} />
        </mesh>
      )}
      <Html position={[0.05, 0.12, 0]} center distanceFactor={7} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
        <div className="w-[230px] select-none" dir="auto">
          <div className={`text-[13px] font-medium leading-tight truncate ${card.done ? "line-through text-muted" : "text-ink-text"}`}>
            {card.title}
          </div>
          <div className="text-[11px] text-muted truncate mt-0.5">{card.subtitle}</div>
        </div>
      </Html>
    </group>
  );
}

/** Moves the camera target smoothly to the focused card. */
function FocusRig({ controls, focus }: { controls: React.MutableRefObject<any>; focus: [number, number] | null }) {
  const goal = useRef<THREE.Vector3 | null>(null);
  useEffect(() => {
    if (focus) goal.current = new THREE.Vector3(focus[0], 0, focus[1]);
  }, [focus]);
  useFrame(({ camera }) => {
    const c = controls.current;
    if (!c || !goal.current) return;
    const delta = goal.current.clone().sub(c.target).multiplyScalar(0.15);
    c.target.add(delta);
    camera.position.add(delta);
    c.update();
    if (delta.lengthSq() < 1e-5) goal.current = null;
  });
  return null;
}

export default function SpaceCanvas({
  cards,
  hasFiles,
  hasDocs = false,
  selectedKey,
  focus,
  onSelect,
  onMove,
  links = [],
}: {
  links?: CanvasLink[];
  cards: CanvasCard[];
  hasFiles: boolean;
  hasDocs?: boolean;
  selectedKey: string | null;
  focus: [number, number] | null;
  onSelect: (key: string | null) => void;
  onMove: (key: string, x: number, y: number) => void;
}) {
  const controls = useRef<any>(null);
  const [dragging, setDragging] = useState(false);
  const headers = useMemo(() => columnHeaders(hasFiles, hasDocs), [hasFiles, hasDocs]);
  const byKey = useMemo(() => new Map(cards.map((c) => [c.key, c])), [cards]);
  // Frame every card on first load: centre on them and back off far enough to fit the widest row.
  const view = useMemo(() => {
    const xs = cards.map((c) => c.x);
    const zs = cards.map((c) => c.y);
    const minX = Math.min(...xs, -4), maxX = Math.max(...xs, 4);
    const minZ = Math.min(...zs, -1), maxZ = Math.max(...zs, 2);
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const h = Math.max(8, (maxX - minX + 3) * 0.95, (maxZ - minZ + 3) * 1.1);
    return { target: [cx, 0, cz] as [number, number, number], camera: [cx, h, cz + h * 0.75] as [number, number, number] };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    // flat: no tone mapping, so the app's colours render as they are (off-white, not grey).
    <Canvas flat shadows dpr={[1, 2]} camera={{ position: view.camera, fov: 42 }} onPointerMissed={() => onSelect(null)}>
      <color attach="background" args={[FLOOR]} />
      <ambientLight intensity={2.6} />
      <directionalLight
        position={[6, 12, 8]}
        intensity={1.4}
        castShadow
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-40}
        shadow-camera-right={40}
        shadow-camera-top={40}
        shadow-camera-bottom={-40}
      />
      {/* Floor: unlit so it is exactly the app's off-white; a second plane only catches soft shadows. */}
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[200, 200]} />
        <meshBasicMaterial color={FLOOR} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]} receiveShadow>
        <planeGeometry args={[200, 200]} />
        <shadowMaterial transparent opacity={0.08} />
      </mesh>
      {headers.map((h) => (
        <Html key={h.label} position={[h.x, 0.02, -1.3]} center distanceFactor={7} style={{ pointerEvents: "none" }}>
          <div className="text-[12px] uppercase tracking-[0.14em] text-muted whitespace-nowrap select-none">{h.label}</div>
        </Html>
      ))}
      {/* Connections: drawn just above the floor, under the cards. */}
      {links.map((l) => {
        const a = byKey.get(l.a);
        const b = byKey.get(l.b);
        if (!a || !b) return null;
        const on = selectedKey === l.a || selectedKey === l.b;
        return (
          <Line
            key={l.id}
            points={[
              [a.x, 0.03, a.y],
              [b.x, 0.03, b.y],
            ]}
            color={SELECT}
            lineWidth={on ? 3 : 1.6}
            transparent
            opacity={on ? 0.85 : 0.4}
          />
        );
      })}
      {cards.map((c) => (
        <Card key={c.key} card={c} selected={c.key === selectedKey} onSelect={onSelect} onMove={onMove} setDragging={setDragging} />
      ))}
      <MapControls
        ref={controls}
        enabled={!dragging}
        target={view.target}
        minDistance={4}
        maxDistance={40}
        maxPolarAngle={Math.PI / 2.6}
        screenSpacePanning={false}
      />
      <FocusRig controls={controls} focus={focus} />
    </Canvas>
  );
}
