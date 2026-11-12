import { CheckCircle2, Download, FileText, RefreshCw, Sparkles, UploadCloud } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api, STATIC } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn } from '@/lib/utils';

type Doc = {
  key: string; kind: 'gos' | 'archivelink'; id: string; archivId?: string; docType?: string;
  sapObjectType: string; sapObjectKey: string; relation: string; title: string; fileExt: string;
  sizeBytes: number | null; created: string | null; loaded?: boolean; parsed?: boolean;
};
type ListResponse = { documents: Doc[]; view: string; stage: string };
type Result = { key: string; status: 'loaded' | 'skipped' | 'failed'; filename?: string; bytes?: number; parsed?: boolean; error?: string };
type Job = { id: string; total: number; done: number; results: Result[]; state: 'running' | 'done' };
type Loaded = { kind: string; sap_object_type: string; docs: number; bytes: number; parsed: number; last_loaded: string };
type TextRow = { filename: string; text_method: string | null; page_count: number | null; text_chars: number | null; content_text: string | null; parse_error: string | null; stage_uri: string };

const SOURCES = { gos: 'Attachments (GOS / SAPoffice)', archivelink: 'ArchiveLink (content repository)' } as const;
const fmtBytes = (n: number | null) => (n == null ? '-' : n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${(n / 1e3).toFixed(0)} KB` : `${n} B`);
const fmtDate = (s: string | null) => (s && s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : '-');
const downloadUrl = (d: Doc) => `/api/documents/download?${new URLSearchParams({
  kind: d.kind, id: d.id, title: d.title, fileExt: d.fileExt, ...(d.archivId ? { archivId: d.archivId } : {}), ...(d.docType ? { docType: d.docType } : {}),
})}`;

export default function Documents() {
  const [kind, setKind] = useState<'gos' | 'archivelink'>('gos');
  const [objectType, setObjectType] = useState('');
  const [filter, setFilter] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ doc: Doc; row: TextRow | null } | null>(null);
  // Bumped when an upload finishes. A reload() captured by the polling effect would still use the
  // source/filter from when the run started, so refresh through the deps instead.
  const [tick, setTick] = useState(0);
  // The attachment list takes ~10s and ArchiveLink ~1s, so a slow earlier response can land after a
  // later one. Tag each response with what it was asked for and ignore any that no longer match.
  const want = `${kind}|${objectType}`;
  const list = useAsync(async () => ({ ...(await api.get<ListResponse>(`/documents?kind=${kind}${objectType ? `&objectType=${encodeURIComponent(objectType)}` : ''}`)), for: want }), [kind, objectType, tick]);
  const loaded = useAsync(() => api.get<Loaded[]>('/documents/loaded'), [tick]);
  const current = list.data?.for === want ? list.data : null;
  const listLoading = list.loading || !current;

  const docs = current?.documents ?? [];
  const types = useMemo(() => [...new Set(docs.map((d) => d.sapObjectType))].sort(), [docs]);
  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return f ? docs.filter((d) => `${d.title} ${d.sapObjectKey} ${d.fileExt}`.toLowerCase().includes(f)) : docs;
  }, [docs, filter]);
  const results = useMemo(() => new Map((job?.results ?? []).map((r) => [r.key, r])), [job]);
  const running = job?.state === 'running';

  useEffect(() => { setPicked(new Set()); }, [kind, objectType]);
  // Poll the ingest run until it finishes, then refresh the loaded flags.
  useEffect(() => {
    if (!job || job.state !== 'running') return;
    const t = setTimeout(async () => {
      try {
        const j = await api.get<Job>(`/documents/ingest/${job.id}`);
        setJob(j);
        if (j.state === 'done') setTick((t) => t + 1);
      } catch (e) { setError(String((e as Error).message)); }
    }, 3000);
    return () => clearTimeout(t);
  }, [job]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (k: string) => setPicked((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const allShown = shown.length > 0 && shown.every((d) => picked.has(d.key));
  const toggleAll = () => setPicked(allShown ? new Set() : new Set(shown.slice(0, 200).map((d) => d.key)));

  const upload = async () => {
    setError(null);
    try {
      setJob(await api.post<Job>('/documents/ingest', { documents: docs.filter((d) => picked.has(d.key)) }));
    } catch (e) { setError(String((e as Error).message)); }
  };
  const showText = async (d: Doc) => {
    setPreview({ doc: d, row: null });
    try { setPreview({ doc: d, row: await api.get<TextRow>(`/documents/text?key=${encodeURIComponent(d.key)}`) }); }
    catch (e) { setError(String((e as Error).message)); }
  };

  const view = list.data?.view ?? 'SAP_JCO_TEST.DOCS.V_DOCUMENTS_FOR_ANALYSIS';
  const totalLoaded = (loaded.data ?? []).reduce((a, r) => a + Number(r.docs), 0);
  const totalParsed = (loaded.data ?? []).reduce((a, r) => a + Number(r.parsed), 0);

  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? list.error} />

      <div className="grid gap-4 md:grid-cols-4">
        <Stat label="Documents in SAP" value={listLoading ? '…' : docs.length.toLocaleString()} hint={SOURCES[kind]} />
        <Stat label="Loaded to Snowflake" value={totalLoaded.toLocaleString()} hint="all sources" />
        <Stat label="Text extracted" value={totalParsed.toLocaleString()} hint="AI_PARSE_DOCUMENT or SAPoffice text" />
        <Stat label="Selected" value={picked.size} hint="at most 200 per run" />
      </div>

      <Card title="SAP documents" actions={<>
        <select value={kind} onChange={(e) => { setKind(e.target.value as typeof kind); setObjectType(''); }}
          className="rounded-lg border border-gray-300 px-2 py-1 text-sm">
          {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select value={objectType} onChange={(e) => setObjectType(e.target.value)} className="rounded-lg border border-gray-300 px-2 py-1 text-sm">
          <option value="">All business objects</option>
          {(objectType && !types.includes(objectType) ? [objectType, ...types] : types).map((t) => <option key={t}>{t}</option>)}
        </select>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter title or key"
          className="w-44 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
        <Button variant="secondary" onClick={() => list.reload()}><RefreshCw className="h-3.5 w-3.5" />Re-read SAP</Button>
        <Button onClick={upload} disabled={!picked.size || running} busy={running}><UploadCloud className="h-3.5 w-3.5" />Upload to Snowflake</Button>
      </>}>
        {job && (
          <div className={cn('mb-3 rounded-lg border px-3 py-2 text-sm', running ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800')}>
            {running ? `Loading ${job.done} of ${job.total}… large PDFs take a minute each to parse.`
              : `Done: ${job.results.filter((r) => r.status === 'loaded').length} loaded, ${job.results.filter((r) => r.status === 'skipped').length} skipped, ` +
                `${job.results.filter((r) => r.status === 'failed').length} failed.`}
          </div>
        )}
        {listLoading ? <Spinner label="Reading document links from SAP over RFC" /> : shown.length ? (
          <div className="max-h-[560px] overflow-y-auto">
            <table className="w-full table-fixed text-sm">
              <colgroup><col className="w-8" /><col className="w-28" /><col className="w-32" /><col /><col className="w-16" /><col className="w-20" /><col className="w-24" /><col className="w-40" /><col className="w-28" /></colgroup>
              <thead className="sticky top-0 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500">
                <th className="py-2"><input type="checkbox" checked={allShown} onChange={toggleAll} /></th>
                <th>Object type</th><th>Object key</th><th>Title</th><th>Type</th><th className="text-right">Size</th><th className="pl-3">Created</th><th>Snowflake</th><th />
              </tr></thead>
              <tbody>{shown.map((d) => {
                const r = results.get(d.key);
                return (
                  <tr key={d.key} className={cn('border-b border-gray-50', picked.has(d.key) && 'bg-sky-50/60')}>
                    <td className="py-1"><input type="checkbox" checked={picked.has(d.key)} onChange={() => toggle(d.key)} /></td>
                    <td className="truncate font-mono text-xs font-semibold" title={d.relation}>{d.sapObjectType}</td>
                    <td className="truncate font-mono text-xs">{d.sapObjectKey}</td>
                    <td className="truncate text-xs" title={r?.filename ?? d.title}>{r?.filename ?? d.title}</td>
                    <td className="text-xs uppercase text-gray-500">{d.fileExt}</td>
                    <td className="text-right text-xs">{fmtBytes(r?.bytes ?? d.sizeBytes)}</td>
                    <td className="pl-3 text-xs">{fmtDate(d.created)}</td>
                    <td className="text-xs">
                      {r ? <span title={r.error}><Badge tone={r.status === 'loaded' ? 'green' : r.status === 'skipped' ? 'gray' : 'red'}>{r.status}</Badge>
                        {r.status !== 'failed' && r.parsed === false && <span className="ml-1 text-amber-700">no text</span>}
                        {r.error && <span className="ml-1 text-gray-500">{r.error.slice(0, 40)}</span>}</span>
                        : d.loaded ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />loaded{d.parsed ? ' + text' : ''}</span>
                        : <span className="text-gray-400">not loaded</span>}
                    </td>
                    <td className="space-x-2 text-right">
                      {!STATIC && <a href={downloadUrl(d)} title="Download the original from SAP" className="inline-flex text-sf-primary hover:text-sf-dark"><Download className="h-4 w-4" /></a>}
                      {(d.loaded || r?.status === 'loaded') && <button onClick={() => showText(d)} title="Show extracted text" className="inline-flex text-sf-primary hover:text-sf-dark"><FileText className="h-4 w-4" /></button>}
                    </td>
                  </tr>
                );
              })}</tbody>
            </table>
          </div>
        ) : <Empty>No documents found for this source{objectType ? ` and object type ${objectType}` : ''}.</Empty>}
      </Card>

      {preview && (
        <Card title={`Extracted text: ${preview.row?.filename ?? preview.doc.title}`} actions={<Button variant="secondary" onClick={() => setPreview(null)}>Close</Button>}>
          {!preview.row ? <Spinner /> : (
            <div className="space-y-2">
              <p className="text-xs text-gray-500">
                {preview.row.text_method ?? 'not parsed'} · {preview.row.page_count ?? '-'} pages · {(preview.row.text_chars ?? 0).toLocaleString()} characters ·
                <span className="ml-1 font-mono">{preview.row.stage_uri}</span>
              </p>
              {preview.row.parse_error && <ErrorBox error={preview.row.parse_error} />}
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-gray-50 p-3 text-xs">{(preview.row.content_text ?? '').slice(0, 20000)}</pre>
            </div>
          )}
        </Card>
      )}

      <Card title="Analyze with CoCo" actions={<Sparkles className="h-4 w-4 text-sf-primary" />}>
        <div className="space-y-3 text-sm">
          <p>Loaded documents are queryable in <span className="font-mono font-semibold">{view}</span> (one row per document with its SAP business
            object and extracted text). Originals are on <span className="font-mono">@{list.data?.stage ?? 'SAP_JCO_TEST.DOCS.SAP_DOCUMENTS'}</span>.
            Ask Cortex Code, for example:</p>
          <ul className="list-disc space-y-1 pl-5 text-xs text-gray-700">
            <li>Summarize every document attached to billing documents (VBRK) in {view}.</li>
            <li>Which SAP business processes do the loaded attachments describe, and which objects have no text?</li>
            <li>Extract the test steps and expected results from the BD3 test script into a table.</li>
            <li>Build a Cortex Search service over {view}.CONTENT_TEXT so an agent can answer questions on these documents.</li>
          </ul>
          {loaded.data?.length ? (
            <table className="w-full text-xs">
              <thead><tr className="border-b text-left uppercase text-gray-500"><th className="py-1">Source</th><th>Object type</th><th className="text-right">Docs</th><th className="text-right">Text</th><th className="text-right">Size</th><th className="pl-4">Last loaded</th></tr></thead>
              <tbody>{loaded.data.map((r) => (
                <tr key={`${r.kind}${r.sap_object_type}`} className="border-b border-gray-50">
                  <td className="py-1">{r.kind}</td><td className="font-mono">{r.sap_object_type}</td><td className="text-right">{r.docs}</td>
                  <td className="text-right">{r.parsed}</td><td className="text-right">{fmtBytes(Number(r.bytes))}</td><td className="pl-4">{String(r.last_loaded).slice(0, 19)}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
