"use client";

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Mic, MicOff, Play, Volume2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { message, type AnalyticsQueryResult } from '@/lib/types';

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export default function VoiceCommander({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [analytics, setAnalytics] = useState<AnalyticsQueryResult | null>(null);
  const [speakResult, setSpeakResult] = useState(false);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    setSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recRef.current?.stop();
    };
  }, []);

  function toggleListen() {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      setStatusNote('Browser Speech Recognition is unavailable here; type your voice instruction below.');
      return;
    }
    try {
      const rec = new Rec();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.onresult = (ev) => {
        const text = Array.from(ev.results)
          .map((r) => r[0]?.transcript || '')
          .join(' ')
          .trim();
        setTranscript(text);
      };
      rec.onerror = (ev) => {
        setStatusNote(`Microphone/speech error: ${ev.error}. You can edit the text command below.`);
        setListening(false);
      };
      rec.onend = () => setListening(false);
      recRef.current = rec;
      rec.start();
      setListening(true);
      setStatusNote('Listening… speak an instruction clearly.');
    } catch (err) {
      setStatusNote(message(err));
      setListening(false);
    }
  }

  function speakText(text: string) {
    if (!speakResult || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  }

  async function executeIntent() {
    const q = transcript.trim().toLowerCase();
    if (!q) return;
    setAnalytics(null);

    if (q.includes('approval')) {
      setStatusNote('Navigated to Approval Center.');
      speakText('Opening Approval Center.');
      onClose();
      router.push('/approvals');
      return;
    }
    if (q.includes('workspace') || q.includes('prepare a crm update') || q.includes('run agent')) {
      setStatusNote('Opened Agent Workspace. Human approval remains enforced before any CRM write.');
      speakText('Opening Agent Workspace.');
      onClose();
      router.push('/workspace');
      return;
    }
    if (q.includes('failed workflow')) {
      onClose();
      router.push('/automations');
      return;
    }
    if (q.includes('document')) {
      onClose();
      router.push('/documents');
      return;
    }
    try {
      const res = await api.intelligence.queryAnalytics(transcript.trim());
      setAnalytics(res);
      setStatusNote(res.answer);
      speakText(res.answer);
    } catch (err) {
      setStatusNote(message(err));
    }
  }

  if (!open) return null;

  return (
    <div className="drawer-backdrop" style={{ justifyContent: 'center', alignItems: 'center' }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Voice Commander"
        className="modal stack"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="section-head">
          <div className="actions">
            <span className="brand-icon" style={{ width: 34, height: 34 }}>
              <Mic size={17} />
            </span>
            <div>
              <h2 style={{ margin: 0 }}>AI Voice Commander</h2>
              <small className="muted">
                {supported ? 'Web Speech API ready · Text fallback enabled' : 'Voice capture fallback · Type command below'}
              </small>
            </div>
          </div>
          <button type="button" className="icon" onClick={onClose} aria-label="Close Voice Commander">
            <X size={16} />
          </button>
        </div>

        <div className="actions">
          <button
            type="button"
            className={listening ? 'secondary' : 'primary'}
            onClick={toggleListen}
          >
            {listening ? <MicOff size={15} /> : <Mic size={15} />}
            {listening ? 'Stop recording' : 'Start microphone'}
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() => setSpeakResult((v) => !v)}
          >
            <Volume2 size={15} />
            {speakResult ? 'Speech output: ON' : 'Speech output: OFF'}
          </button>
        </div>

        <label>
          Editable command transcript
          <textarea
            rows={2}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder='Try "Show pending approvals", "Find leads with budget above 50 lakh", or "Open the agent workspace"'
          />
        </label>

        <div className="actions">
          {[
            'Show pending approvals',
            'Find leads with a budget above 50 lakh',
            'Open the agent workspace',
          ].map((preset) => (
            <button key={preset} type="button" className="tag" style={{ cursor: 'pointer' }} onClick={() => setTranscript(preset)}>
              {preset}
            </button>
          ))}
        </div>

        {statusNote ? <div className="banner banner-demo">{statusNote}</div> : null}

        {analytics ? (
          <div className="panel panel-sage stack">
            <strong>{analytics.answer}</strong>
            <small className="mono muted">Source: {analytics.data_source}</small>
          </div>
        ) : null}

        <div className="section-head">
          <small className="muted">Commands never bypass authorization or human approval gates.</small>
          <button type="button" className="primary" onClick={() => void executeIntent()} disabled={!transcript.trim()}>
            <Play size={14} />
            Confirm & run command
          </button>
        </div>
      </div>
    </div>
  );
}
