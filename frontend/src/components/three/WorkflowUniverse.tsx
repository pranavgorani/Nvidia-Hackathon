"use client";

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { usePreferences } from '@/lib/preferences';

const AGENTS = [
  { id: 'doc', label: 'Document Intelligence', role: 'Ingest & validate files', implemented: true, color: '#2563EB' },
  { id: 'extract', label: 'Extraction Agent', role: 'Extract fields & citations', implemented: true, color: '#7C3AED' },
  { id: 'plan', label: 'Orchestrator Planner', role: 'Draft CRM action & match duplicates', implemented: true, color: '#76B900' },
  { id: 'policy', label: 'Policy & Risk Sentinel', role: 'Prompt-injection & schema guard', implemented: true, color: '#B45309' },
  { id: 'exec', label: 'CRM Execution Kernel', role: 'Compare-and-set DB write + SHA-256 receipt', implemented: true, color: '#15803D' },
];

export default function WorkflowUniverse({
  workflowStatus = 'idle',
  providerName = 'unconfigured',
}: {
  workflowStatus?: string;
  providerName?: string;
}) {
  const { enable3d, quality3d, pauseAnimations } = usePreferences();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState(0);
  const [webglFailed, setWebglFailed] = useState(false);

  const staticMode = !enable3d || quality3d === 'low' || webglFailed;

  useEffect(() => {
    if (staticMode || !canvasRef.current) return;
    const container = canvasRef.current;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(container.clientWidth || 360, container.clientHeight || 190);
    container.replaceChildren();
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(45, (container.clientWidth || 360) / (container.clientHeight || 190), 0.1, 50);
    camera.position.set(0, 0.8, 6.2);

    const group = new THREE.Group();
    scene.add(group);

    const meshes: THREE.Mesh[] = [];
    const geos: THREE.BufferGeometry[] = [];
    const mats: THREE.Material[] = [];

    AGENTS.forEach((agent, idx) => {
      const x = (idx - 2) * 1.35;
      const y = idx % 2 === 0 ? 0.25 : -0.25;
      const geo = new THREE.OctahedronGeometry(0.36, 0);
      const mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(agent.color),
        wireframe: idx !== selected,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, 0);
      group.add(mesh);
      meshes.push(mesh);
      geos.push(geo);
      mats.push(mat);
    });

    const linePts = meshes.map((m) => m.position.clone());
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x76b900, transparent: true, opacity: 0.55 });
    group.add(new THREE.Line(lineGeo, lineMat));

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!pauseAnimations) {
        meshes.forEach((m, i) => {
          m.rotation.y += dt * (i === selected ? 1.1 : 0.45);
        });
      }
      renderer?.render(scene, camera);
      if (!pauseAnimations) rafId = requestAnimationFrame(tick);
    };
    renderer.render(scene, camera);
    if (!pauseAnimations) rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      lineGeo.dispose();
      lineMat.dispose();
      renderer?.dispose();
    };
  }, [staticMode, pauseAnimations, selected]);

  const active = AGENTS[selected] || AGENTS[0];

  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="three-stage" style={{ minHeight: 175, height: 175 }}>
        <div className="three-overlay-tag">
          <span className="tag ai">Orchestration · {workflowStatus.replace(/_/g, ' ')}</span>
        </div>
        {staticMode ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-around', height: '100%', padding: '32px 12px 12px' }}>
            {AGENTS.map((a, idx) => (
              <div
                key={a.id}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 10,
                  border: `2px solid ${a.color}`,
                  background: selected === idx ? 'var(--selected-nav)' : 'var(--panel)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {idx + 1}
              </div>
            ))}
          </div>
        ) : (
          <div ref={canvasRef} style={{ width: '100%', height: '100%' }} />
        )}
      </div>

      <div className="actions">
        {AGENTS.map((a, idx) => (
          <button
            key={a.id}
            type="button"
            className={selected === idx ? 'primary' : 'secondary'}
            style={{ fontSize: 11, padding: '4px 9px', minHeight: 28 }}
            onClick={() => setSelected(idx)}
          >
            {a.label}
          </button>
        ))}
      </div>

      <div className="section-head" style={{ fontSize: 12 }}>
        <span className="muted">
          <strong>{active.label}:</strong> {active.role}
        </span>
        <span className="tag mono">Adapter: {providerName}</span>
      </div>
    </div>
  );
}
