"use client";

import { CheckCircle2, FileText, Lock, ShieldCheck, Sparkles, Users } from 'lucide-react';

const STAGES = [
  { key: 'upload', label: 'Original Document', icon: FileText },
  { key: 'extract', label: 'Text Extraction', icon: Sparkles },
  { key: 'structured', label: 'Structured Fields', icon: CheckCircle2 },
  { key: 'approval', label: 'Human Approval', icon: Lock },
  { key: 'crm', label: 'Verified CRM Record', icon: Users },
];

export default function DocumentPipeline({ status = 'uploaded' }: { status?: string }) {
  const activeIndex =
    status === 'completed' ? 4 : status === 'review_required' ? 2 : status === 'processing' ? 1 : 0;

  return (
    <div className="panel panel-sage stack" style={{ gap: 12 }}>
      <div className="section-head">
        <strong>Document Transformation Pipeline</strong>
        <span className="tag ai">Status: {status.replace(/_/g, ' ')}</span>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
          gap: 10,
        }}
      >
        {STAGES.map((st, idx) => {
          const Icon = st.icon;
          const reached = idx <= activeIndex;
          return (
            <div
              key={st.key}
              className="panel"
              style={{
                padding: '10px 12px',
                borderColor: reached ? 'var(--nvidia-green)' : 'var(--border)',
                background: reached ? 'var(--selected-nav)' : 'var(--panel)',
                display: 'grid',
                gap: 6,
              }}
            >
              <div className="actions" style={{ justifyContent: 'space-between' }}>
                <Icon size={15} />
                <span className="mono muted" style={{ fontSize: 11 }}>0{idx + 1}</span>
              </div>
              <strong style={{ fontSize: 12 }}>{st.label}</strong>
            </div>
          );
        })}
      </div>
      <div className="actions muted" style={{ fontSize: 12 }}>
        <ShieldCheck size={14} />
        <span>Fields and evidence snippets originate directly from uploaded text or reviewed human edits.</span>
      </div>
    </div>
  );
}
