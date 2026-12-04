"use client";

import { useMemo, useState } from 'react';
import type { KnowledgeGraph, KnowledgeGraphNode } from '@/lib/types';

const KIND_COLORS: Record<string, string> = {
  document: '#2563EB',
  workflow: '#7C3AED',
  approval: '#B45309',
  lead: '#15803D',
};

const COLUMNS: Record<string, number> = {
  document: 90,
  workflow: 260,
  approval: 430,
  lead: 600,
};

export default function KnowledgeGraph3D({ graph }: { graph: KnowledgeGraph }) {
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [selectedNode, setSelectedNode] = useState<KnowledgeGraphNode | null>(null);

  const visibleNodes = useMemo(() => {
    const base = graph.nodes.slice(0, 32);
    return kindFilter === 'all' ? base : base.filter((n) => n.kind === kindFilter);
  }, [graph.nodes, kindFilter]);

  const positioned = useMemo(() => {
    const byKindCount: Record<string, number> = {};
    const map = new Map<string, { node: KnowledgeGraphNode; x: number; y: number }>();
    for (const node of visibleNodes) {
      const idx = byKindCount[node.kind] || 0;
      byKindCount[node.kind] = idx + 1;
      const x = COLUMNS[node.kind] || 320;
      const y = 36 + idx * 42;
      map.set(node.id, { node, x, y });
    }
    return map;
  }, [visibleNodes]);

  const maxY = Math.max(220, ...Array.from(positioned.values()).map((p) => p.y + 36));

  return (
    <div className="stack">
      <div className="section-head">
        <div className="actions">
          {(['all', 'document', 'workflow', 'approval', 'lead'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className={kindFilter === k ? 'primary' : 'secondary'}
              style={{ fontSize: 12, padding: '5px 10px', minHeight: 30 }}
              onClick={() => setKindFilter(k)}
            >
              <span className="caps">{k}</span>
            </button>
          ))}
        </div>
        <span className="mono muted" style={{ fontSize: 12 }}>
          {graph.nodes.length} nodes · {graph.edges.length} verified edges
        </span>
      </div>

      <div className="columns">
        <div className="panel" style={{ padding: 12, overflowX: 'auto' }}>
          <svg viewBox={`0 0 720 ${maxY}`} width="100%" style={{ minWidth: 520, display: 'block' }} role="img" aria-label="Tenant entity knowledge graph">
            {['Documents', 'Workflows', 'Approvals', 'CRM Leads'].map((col, idx) => (
              <text key={col} x={90 + idx * 170} y={18} textAnchor="middle" fill="var(--fg-secondary)" fontSize="11" fontWeight="700">
                {col}
              </text>
            ))}

            {graph.edges.map((edge, idx) => {
              const s = positioned.get(edge.source);
              const t = positioned.get(edge.target);
              if (!s || !t) return null;
              return (
                <line
                  key={`${edge.source}-${edge.target}-${idx}`}
                  x1={s.x + 58}
                  y1={s.y}
                  x2={t.x - 58}
                  y2={t.y}
                  stroke="#76B900"
                  strokeOpacity="0.45"
                  strokeWidth="1.5"
                />
              );
            })}

            {Array.from(positioned.values()).map(({ node, x, y }) => {
              const color = KIND_COLORS[node.kind] || '#66756C';
              const isSelected = selectedNode?.id === node.id;
              return (
                <g key={node.id} style={{ cursor: 'pointer' }} onClick={() => setSelectedNode(node)}>
                  <rect
                    x={x - 62}
                    y={y - 14}
                    width={124}
                    height={28}
                    rx={7}
                    fill={isSelected ? 'var(--selected-nav)' : 'var(--panel)'}
                    stroke={isSelected ? '#76B900' : color}
                    strokeWidth={isSelected ? 2 : 1.25}
                  />
                  <text x={x} y={y + 4} textAnchor="middle" fill="var(--fg)" fontSize="10" fontWeight="600">
                    {node.label.length > 17 ? `${node.label.slice(0, 16)}…` : node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="panel panel-sage stack">
          <strong>Entity Inspector</strong>
          {selectedNode ? (
            <>
              <div className="actions">
                <span className="tag ai">{selectedNode.kind}</span>
                <span className="tag">{selectedNode.status}</span>
              </div>
              <strong className="break">{selectedNode.label}</strong>
              <pre className="code">{JSON.stringify(selectedNode.meta, null, 2)}</pre>
            </>
          ) : (
            <p className="muted">
              Click any node to inspect verified database identifiers, statuses, and linked evidence.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
