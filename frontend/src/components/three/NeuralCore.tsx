"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { usePreferences } from '@/lib/preferences';

export type CorePipelineState =
  | 'idle'
  | 'ingestion'
  | 'processing'
  | 'planning'
  | 'paused_for_approval'
  | 'executing'
  | 'verified'
  | 'failed';

const STATE_META: Record<CorePipelineState, { label: string; colorHex: number; tagClass: string; speed: number }> = {
  idle: { label: 'IDLE · ARCTIC STANDBY', colorHex: 0x76b900, tagClass: 'positive', speed: 0.25 },
  ingestion: { label: 'DOCUMENT INGESTION', colorHex: 0x2563eb, tagClass: 'demo', speed: 0.65 },
  processing: { label: 'NEURAL EXTRACTION', colorHex: 0x7c3aed, tagClass: 'ai', speed: 0.9 },
  planning: { label: 'AGENT PLANNING', colorHex: 0x7c3aed, tagClass: 'ai', speed: 0.8 },
  paused_for_approval: { label: 'PENDING HUMAN APPROVAL', colorHex: 0xb45309, tagClass: 'waiting', speed: 0.14 },
  executing: { label: 'EXECUTING AUTHORIZED ACTION', colorHex: 0x76b900, tagClass: 'positive', speed: 1.0 },
  verified: { label: 'VERIFIED EXECUTION', colorHex: 0x15803d, tagClass: 'positive', speed: 0.45 },
  failed: { label: 'EXECUTION ATTENTION REQUIRED', colorHex: 0xdc2626, tagClass: 'negative', speed: 0.12 },
};

const MODULES = [
  { name: 'Document Intelligence', detail: 'PDF & UTF-8 text ingestion with citation tracking' },
  { name: 'Extraction Engine', detail: 'Schema-validated structured field extraction' },
  { name: 'Policy & Risk Sentinel', detail: 'Prompt injection scan & SHA-256 binding hash' },
  { name: 'CRM Execution Kernel', detail: 'Atomic database write + read-back receipt' },
];

export default function NeuralCore({
  state = 'idle',
  activeWorkflows = 0,
  pendingApprovals = 0,
  verifiedReceipts = 0,
}: {
  state?: CorePipelineState;
  activeWorkflows?: number;
  pendingApprovals?: number;
  verifiedReceipts?: number;
}) {
  const { enable3d, quality3d, pauseAnimations } = usePreferences();
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [selectedModule, setSelectedModule] = useState<number>(0);

  const meta = useMemo(() => STATE_META[state] || STATE_META.idle, [state]);
  const useStaticFallback = !enable3d || quality3d === 'low' || webglFailed;

  useEffect(() => {
    if (useStaticFallback || !mountRef.current) return;
    const container = mountRef.current;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: quality3d === 'ultra', alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebglFailed(true);
      return;
    }

    const dprCap = quality3d === 'ultra' ? 2 : 1.5;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap));
    renderer.setSize(container.clientWidth || 380, container.clientHeight || 260);
    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      45,
      (container.clientWidth || 380) / (container.clientHeight || 260),
      0.1,
      100
    );
    camera.position.z = 5.4;

    const group = new THREE.Group();
    scene.add(group);

    // Inner icosahedron core
    const detail = quality3d === 'ultra' ? 2 : 1;
    const icoGeo = new THREE.IcosahedronGeometry(1.45, detail);
    const wireGeo = new THREE.WireframeGeometry(icoGeo);
    const wireMat = new THREE.LineBasicMaterial({
      color: meta.colorHex,
      transparent: true,
      opacity: 0.42,
    });
    const wire = new THREE.LineSegments(wireGeo, wireMat);
    group.add(wire);

    // Translucent inner sphere
    const innerGeo = new THREE.SphereGeometry(1.02, 24, 24);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
    });
    group.add(new THREE.Mesh(innerGeo, innerMat));

    // Neural node points on outer shell
    const nodeCount = quality3d === 'ultra' ? 240 : 120;
    const positions = new Float32Array(nodeCount * 3);
    for (let i = 0; i < nodeCount; i += 1) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / nodeCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 1.65 + (i % 3) * 0.14;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const ptsMat = new THREE.PointsMaterial({ color: meta.colorHex, size: 0.065, transparent: true, opacity: 0.88 });
    group.add(new THREE.Points(ptsGeo, ptsMat));

    // Orbit ring
    const ringGeo = new THREE.TorusGeometry(2.15, 0.014, 8, 72);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x356b32, transparent: true, opacity: 0.35 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2.6;
    group.add(ring);

    let dragging = false;
    let prevX = 0;
    let prevY = 0;
    let targetRotY = 0.4;
    let targetRotX = 0.2;

    const onDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      targetRotY += (e.clientX - prevX) * 0.008;
      targetRotX += (e.clientY - prevY) * 0.008;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onUp = () => {
      dragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      camera.position.z = Math.max(3.6, Math.min(7.5, camera.position.z + e.deltaY * 0.004));
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    let inView = true;
    const io = new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? true;
    });
    io.observe(container);

    const ro = new ResizeObserver(() => {
      if (!renderer || !container) return;
      const w = container.clientWidth || 380;
      const h = container.clientHeight || 260;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    let rafId = 0;
    let last = performance.now();
    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (inView) {
        if (!pauseAnimations && !dragging) {
          targetRotY += dt * meta.speed;
        }
        group.rotation.y += (targetRotY - group.rotation.y) * 0.08;
        group.rotation.x += (targetRotX - group.rotation.x) * 0.08;
        ring.rotation.z += pauseAnimations ? 0 : dt * 0.25;
        renderer?.render(scene, camera);
      }
      if (!pauseAnimations) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    renderer.render(scene, camera);
    if (!pauseAnimations) {
      rafId = requestAnimationFrame(renderFrame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      io.disconnect();
      ro.disconnect();
      dom.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      dom.removeEventListener('wheel', onWheel);
      icoGeo.dispose();
      wireGeo.dispose();
      wireMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      ptsGeo.dispose();
      ptsMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      renderer?.dispose();
    };
  }, [useStaticFallback, quality3d, pauseAnimations, meta]);

  const active = MODULES[selectedModule] || MODULES[0];

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div
        className="three-stage"
        style={{ height: 250 }}
        aria-label={`Interactive 3D Neural Intelligence Core showing status ${meta.label}`}
      >
        <div className="three-overlay-tag">
          <span className={`tag ${meta.tagClass}`}>{meta.label}</span>
        </div>

        {useStaticFallback ? (
          <div style={{ display: 'grid', placeItems: 'center', height: '100%', padding: 18 }}>
            <svg viewBox="0 0 220 140" width="220" height="140" aria-hidden="true">
              <circle cx="110" cy="70" r="52" fill="none" stroke="#DCE5D8" strokeWidth="1.5" strokeDasharray="4 4" />
              <circle cx="110" cy="70" r="34" fill="#EDF3E8" stroke="#76B900" strokeWidth="2" />
              <circle cx="58" cy="70" r="5" fill="#7C3AED" />
              <circle cx="162" cy="70" r="5" fill="#15803D" />
              <circle cx="110" cy="18" r="5" fill="#2563EB" />
              <circle cx="110" cy="122" r="5" fill="#B45309" />
              <line x1="63" y1="70" x2="157" y2="70" stroke="#76B900" strokeOpacity="0.5" />
              <line x1="110" y1="23" x2="110" y2="117" stroke="#76B900" strokeOpacity="0.5" />
            </svg>
          </div>
        ) : (
          <div ref={mountRef} style={{ width: '100%', height: '100%', cursor: 'grab' }} />
        )}
      </div>

      <div className="actions">
        {MODULES.map((m, idx) => (
          <button
            key={m.name}
            type="button"
            className={selectedModule === idx ? 'primary' : 'secondary'}
            style={{ fontSize: 11, padding: '4px 9px', minHeight: 28 }}
            onClick={() => setSelectedModule(idx)}
          >
            {m.name}
          </button>
        ))}
      </div>

      <div className="section-head" style={{ fontSize: 12 }}>
        <span className="muted">{active.detail}</span>
        <span className="mono muted">
          Active: {activeWorkflows} · Pending: {pendingApprovals} · Receipts: {verifiedReceipts}
        </span>
      </div>
    </div>
  );
}
