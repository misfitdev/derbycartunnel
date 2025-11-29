import React, { Suspense, useMemo, useRef } from "react";
import { ContactShadows, Environment } from "@react-three/drei";
import { Canvas, useLoader } from "@react-three/fiber";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import * as THREE from "three";

import type { Rotation } from "../lib/types";

const clampDegrees = (value: number) => {
  if (value > 180) return 180;
  if (value < -180) return -180;
  return Number(value.toFixed(2));
};

const rotationToRadians = (rotation: Rotation): [number, number, number] => [
  THREE.MathUtils.degToRad(rotation.x),
  THREE.MathUtils.degToRad(rotation.y),
  THREE.MathUtils.degToRad(rotation.z)
];

function Model({ url, rotation }: { url: string; rotation: Rotation }) {
  const geometry = useLoader(STLLoader, url);
  const scale = useMemo(() => {
    geometry.center();
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();

    const boundingBox = geometry.boundingBox;
    if (!boundingBox) return 1;

    const size = new THREE.Vector3();
    boundingBox.getSize(size);
    const maxDimension = Math.max(size.x, size.y, size.z);
    if (!isFinite(maxDimension) || maxDimension <= 0) {
      return 1;
    }

    const TARGET_SIZE = 0.8;
    return TARGET_SIZE / maxDimension;
  }, [geometry]);

  return (
    <mesh geometry={geometry} rotation={rotationToRadians(rotation)} scale={scale} castShadow receiveShadow>
      <meshStandardMaterial color="#22d3ee" metalness={0.1} roughness={0.35} />
    </mesh>
  );
}

function WindOverlay() {
  const arrowColor = "#38bdf8";
  return (
    <div
      style={{
        position: "absolute",
        top: "1rem",
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        alignItems: "center",
        gap: "0.5rem",
        padding: "0.4rem 0.85rem",
        borderRadius: "999px",
        background: "rgba(15, 23, 42, 0.92)",
        border: "1px solid rgba(148, 163, 184, 0.45)",
        color: "#f8fafc",
        fontWeight: 600,
        letterSpacing: "0.08em",
        fontSize: "0.8rem",
        boxShadow: "0 12px 30px rgba(0, 0, 0, 0.35)",
        pointerEvents: "none",
        zIndex: 2
      }}
    >
      <span>Wind</span>
      <svg width="100" height="18" viewBox="0 0 100 18" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="windGradient" x1="0" y1="9" x2="100" y2="9" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={arrowColor} stopOpacity="0.2" />
            <stop offset="50%" stopColor={arrowColor} stopOpacity="0.7" />
            <stop offset="100%" stopColor={arrowColor} />
          </linearGradient>
        </defs>
        <line x1="0" y1="9" x2="85" y2="9" stroke="url(#windGradient)" strokeWidth="4" strokeLinecap="round" />
        <path d="M85 2 L100 9 L85 16" fill={arrowColor} />
      </svg>
      <span style={{ color: "#bae6fd" }}>+X</span>
    </div>
  );
}

type ViewerCanvasProps = {
  fileUrl: string | null;
  rotation: Rotation;
  onRotationChange?: (rotation: Rotation) => void;
};

export function ViewerCanvas({ fileUrl, rotation, onRotationChange }: ViewerCanvasProps) {
  if (!fileUrl) {
    return (
      <div style={{
        background: "#1e293b",
        borderRadius: "0.75rem",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#94a3b8",
        minHeight: "420px"
      }}>
        Upload an STL to preview it here.
      </div>
    );
  }

  const isDraggable = Boolean(onRotationChange);
  const dragState = useRef<{ x: number; y: number } | null>(null);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggable) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = { x: event.clientX, y: event.clientY };
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggable) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    dragState.current = null;
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggable || !dragState.current || !onRotationChange) return;
    const { x, y } = dragState.current;
    const deltaX = event.clientX - x;
    const deltaY = event.clientY - y;
    if (deltaX === 0 && deltaY === 0) return;
    dragState.current = { x: event.clientX, y: event.clientY };

    const sensitivity = 0.35;
    const updated: Rotation = {
      x: rotation.x,
      y: clampDegrees(rotation.y + deltaY * sensitivity),
      z: clampDegrees(rotation.z + deltaX * sensitivity)
    };
    onRotationChange(updated);
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onPointerMove={handlePointerMove}
      style={{
        height: "420px",
        borderRadius: "0.75rem",
        overflow: "hidden",
        background: "#020617",
        position: "relative",
        cursor: isDraggable ? "grab" : "default"
      }}
    >
      <WindOverlay />
      <Canvas camera={{ position: [2, 1.5, 2], fov: 45 }} shadows>
        <color attach="background" args={["#020617"]} />
        <ambientLight intensity={0.3} />
        <directionalLight position={[3, 5, 2]} intensity={1.2} castShadow />
        <Suspense fallback={null}>
          <Model url={fileUrl} rotation={rotation} />
          <Environment preset="warehouse" />
        </Suspense>
        <ContactShadows position={[0, -0.4, 0]} opacity={0.4} scale={10} blur={2} far={2} />
      </Canvas>
      {isDraggable && (
        <div
          style={{
            position: "absolute",
            right: "1rem",
            bottom: "1rem",
            background: "rgba(15, 23, 42, 0.85)",
            color: "#e2e8f0",
            padding: "0.3rem 0.65rem",
            borderRadius: "999px",
            fontSize: "0.75rem",
            letterSpacing: "0.04em",
            pointerEvents: "none",
            border: "1px solid rgba(148, 163, 184, 0.35)"
          }}
        >
          Drag to rotate model
        </div>
      )}
    </div>
  );
}
