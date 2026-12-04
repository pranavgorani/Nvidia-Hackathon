"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { FileText, RefreshCw, Save, Sparkles, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import {
  human,
  localTime,
  message,
  type DocumentRow,
  type Extraction,
} from '@/lib/types';
import { DemoBadge, LoadState, PageTitle, Tag } from '@/components/ConsoleUI';
import DocumentPipeline from '@/components/three/DocumentPipeline';

const EDITABLE_KEYS = [
  'customer_name',
  'email',
  'phone',
  'preferred_location',
  'property_type',
  'budget',
  'bedrooms',
  'requirements',
] as const;

export default function DocumentsPage() {
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [viewLayout, setViewLayout] = useState<'list' | 'grid'>('list');
  const [dragging, setDragging] = useState(false);
  const [selectedDoc, setSelectedDoc] = useState<DocumentRow | null>(null);
  const [extraction, setExtraction] = useState<Extraction | null>(null);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [changeReason, setChangeReason] = useState('Human reviewer verification');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const syncEditForm = useCallback((ext: Extraction | null) => {
    if (!ext) {
      setEditFields({});
      return;
    }
    const next: Record<string, string> = {};
    for (const key of EDITABLE_KEYS) {
      const val = ext[key];
      next[key] = val === null || val === undefined ? '' : String(val);
    }
    setEditFields(next);
  }, []);

  const openDocument = useCallback(
    async (docId: string) => {
      try {
        setActionError('');
        const res = await api.documents.get(docId);
        setSelectedDoc(res.document);
        setExtraction(res.extraction);
        syncEditForm(res.extraction);
      } catch (err) {
        setActionError(message(err));
      }
    },
    [syncEditForm]
  );

  const loadDocs = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError('');
      const list = await api.documents.list(statusFilter || undefined);
      setDocuments(list);
      if (list.length > 0 && !selectedDoc) {
        await openDocument(list[0].id);
      }
    } catch (err) {
      setLoadError(message(err));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedDoc, openDocument]);

  useEffect(() => {
    loadDocs();
    const onRefresh = () => {
      void loadDocs();
    };
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, [loadDocs]);

  async function uploadSingleFile(file: File) {
    try {
      setUploading(true);
      setActionError('');
      setStatusMessage('');
      const uploaded = await api.documents.upload(file);
      setStatusMessage(`Uploaded ${uploaded.original_name}.`);
      const list = await api.documents.list(statusFilter || undefined);
      setDocuments(list);
      await openDocument(uploaded.id);
    } catch (err) {
      setActionError(message(err));
    } finally {
      setUploading(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadSingleFile(file);
    e.target.value = '';
  }

  async function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) await uploadSingleFile(file);
  }

  async function handleProcess(docId: string) {
    try {
      setProcessingId(docId);
      setActionError('');
      setStatusMessage('');
      const ext = await api.documents.process(docId);
      setExtraction(ext);
      syncEditForm(ext);
      await openDocument(docId);
      setDocuments(await api.documents.list(statusFilter || undefined));
      setStatusMessage('Document extraction completed.');
    } catch (err) {
      setActionError(message(err));
    } finally {
      setProcessingId(null);
    }
  }

  async function handleSaveReview(e: React.FormEvent) {
    e.preventDefault();
    if (!extraction) return;
    try {
      setSavingReview(true);
      setActionError('');
      setStatusMessage('');
      const updated = await api.documents.reviewExtraction(
        extraction.id,
        editFields,
        changeReason.trim() || 'Human reviewer verification'
      );
      setExtraction(updated);
      syncEditForm(updated);
      setDocuments(await api.documents.list(statusFilter || undefined));
      setStatusMessage('Reviewed extraction saved with revision history.');
    } catch (err) {
      setActionError(message(err));
    } finally {
      setSavingReview(false);
    }
  }

  const filteredDocs = documents.filter((doc) =>
    search.trim()
      ? doc.original_name.toLowerCase().includes(search.trim().toLowerCase())
      : true
  );

  const meta = (extraction?.field_metadata_json || {}) as Record<
    string,
    { snippet?: string; page?: number; confidence?: number; status?: string }
  >;

  return (
    <div className="stack">
      <PageTitle
        title="Documents"
        description="Upload property inquiries (PDF, PNG, JPEG, TXT, CSV), inspect source snippets, and verify extracted CRM fields."
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.txt,.csv"
          onChange={handleFileUpload}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
          aria-label="Select document file"
        />
        <button
          type="button"
          className="primary"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
        >
          <Upload size={15} />
          {uploading ? 'Uploading…' : 'Upload document'}
        </button>
      </PageTitle>

      <LoadState loading={loading} error={loadError} reload={loadDocs} />
      {actionError ? (
        <div role="alert" className="error">
          {actionError}
        </div>
      ) : null}
      {statusMessage ? <div className="banner banner-demo">{statusMessage}</div> : null}

      <div
        className={`upload-dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload size={22} />
        <strong>Drag & drop an inquiry document or click to browse</strong>
        <small className="muted">Supports PDF, PNG, JPEG, TXT, and CSV (max 25 MB)</small>
      </div>

      <DocumentPipeline status={selectedDoc?.processing_status || 'uploaded'} />

      <section className="panel filters">
        <label>
          Search filename
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by file name…"
          />
        </label>
        <label>
          Processing status
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="uploaded">Uploaded</option>
            <option value="review_required">Review required</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
          </select>
        </label>
        <div className="actions">
          <button
            type="button"
            className="secondary"
            onClick={() => setViewLayout(viewLayout === 'list' ? 'grid' : 'list')}
          >
            {viewLayout === 'list' ? 'Grid view' : 'List view'}
          </button>
          <button className="secondary" onClick={loadDocs} disabled={loading}>
            <RefreshCw size={14} />
            Refresh
          </button>
        </div>
      </section>

      <div className="columns">
        <section className="panel stack">
          <div className="section-head">
            <h2>Uploaded documents</h2>
            <span className="muted">{filteredDocs.length} shown</span>
          </div>
          {filteredDocs.length === 0 ? (
            <p className="empty">No documents match the current filters.</p>
          ) : (
            <div
              className={viewLayout === 'grid' ? 'grid-two' : 'data-list'}
              style={viewLayout === 'grid' ? { gap: 10 } : undefined}
            >
              {filteredDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => openDocument(doc.id)}
                  className={viewLayout === 'grid' ? 'panel' : 'data-row'}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    cursor: 'pointer',
                    background: selectedDoc?.id === doc.id ? 'var(--selected-nav)' : 'transparent',
                    borderColor: selectedDoc?.id === doc.id ? 'var(--nvidia-green)' : undefined,
                    padding: viewLayout === 'grid' ? 12 : '12px 8px',
                    borderRadius: 8,
                  }}
                >
                  <div>
                    <strong className="break">
                      {doc.original_name} {doc.is_demo ? <DemoBadge /> : null}
                    </strong>
                    <small>
                      {doc.mime_type} · {localTime(doc.created_at)}
                    </small>
                  </div>
                  <Tag value={doc.processing_status} />
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="panel stack">
          {!selectedDoc ? (
            <p className="empty">Select a document on the left to inspect its content and extracted fields.</p>
          ) : (
            <>
              <div className="section-head">
                <div>
                  <h2>
                    {selectedDoc.original_name} {selectedDoc.is_demo ? <DemoBadge /> : null}
                  </h2>
                  <small className="muted">
                    {selectedDoc.mime_type} · {selectedDoc.file_size} bytes · Uploaded{' '}
                    {localTime(selectedDoc.created_at)}
                  </small>
                </div>
                <div className="actions">
                  {!selectedDoc.is_demo ? (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => handleProcess(selectedDoc.id)}
                      disabled={processingId === selectedDoc.id}
                    >
                      <Sparkles size={14} />
                      {processingId === selectedDoc.id
                        ? 'Extracting…'
                        : extraction
                        ? 'Reprocess'
                        : 'Run extraction'}
                    </button>
                  ) : null}
                  <Link href="/workspace" className="primary">
                    <FileText size={14} />
                    Open in workspace
                  </Link>
                </div>
              </div>

              {selectedDoc.is_demo || selectedDoc.storage_path === 'demo://no-source-file' ? (
                <div className="banner banner-demo">
                  Demo record — no source file attached. Synthetic records cannot be downloaded or re-extracted.
                </div>
              ) : null}

              <div className="grid-two">
                <div className="stack">
                  <h3>Source text preview</h3>
                  <pre className="code">
                    {selectedDoc.raw_text || 'Click Run extraction to parse text from this document.'}
                  </pre>
                </div>

                <div className="stack">
                  <div className="section-head">
                    <h3>Structured extraction</h3>
                    {extraction ? <Tag value={extraction.review_status} /> : null}
                  </div>

                  {!extraction ? (
                    <p className="muted">No extraction created for this document yet.</p>
                  ) : (
                    <form onSubmit={handleSaveReview} className="stack">
                      <small className="muted">
                        Confidence scores below are heuristic estimates, not calibrated probabilities.
                      </small>
                      {EDITABLE_KEYS.map((key) => {
                        const info = meta[key];
                        return (
                          <label key={key}>
                            <span className="section-head">
                              <span className="caps">{human(key)}</span>
                              {typeof info?.confidence === 'number' ? (
                                <span className="muted mono">
                                  est {Math.round(info.confidence * 100)}%
                                  {info.page ? ` · p.${info.page}` : ''}
                                </span>
                              ) : null}
                            </span>
                            <input
                              value={editFields[key] || ''}
                              onChange={(e) =>
                                setEditFields((prev) => ({ ...prev, [key]: e.target.value }))
                              }
                            />
                            {info?.snippet ? (
                              <small className="muted break">Citation: {info.snippet}</small>
                            ) : null}
                          </label>
                        );
                      })}
                      <label>
                        Change reason
                        <input
                          value={changeReason}
                          onChange={(e) => setChangeReason(e.target.value)}
                        />
                      </label>
                      {!selectedDoc.is_demo ? (
                        <button type="submit" className="primary" disabled={savingReview}>
                          <Save size={14} />
                          {savingReview ? 'Saving review…' : 'Save extraction review'}
                        </button>
                      ) : null}
                    </form>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
