"use client";

import dynamic from 'next/dynamic';

export const DynamicNeuralCore = dynamic(() => import('./NeuralCore'), {
  ssr: false,
  loading: () => <div className="skeleton-card" style={{ height: 250 }} aria-label="Loading 3D neural core…" />,
});

export const DynamicWorkflowUniverse = dynamic(() => import('./WorkflowUniverse'), {
  ssr: false,
  loading: () => <div className="skeleton-card" style={{ height: 175 }} aria-label="Loading workflow universe…" />,
});

export const DynamicKnowledgeGraph = dynamic(() => import('./KnowledgeGraph3D'), {
  ssr: false,
  loading: () => <div className="skeleton-card" style={{ height: 220 }} aria-label="Loading knowledge graph…" />,
});
