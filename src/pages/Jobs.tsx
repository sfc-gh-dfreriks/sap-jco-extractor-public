import { Activity, Play, RotateCcw, Scale, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PageProps } from '@/App';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api, type CaptureHealth, type ExtractionObject, type Job } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { fmt } from '@/lib/utils';
import { SchemaBadge } from './Catalog';

const tone = (s?: string) => (s === 'succeeded' ? 'green' : s === 'failed' ? 'red' : 'blue');
const verdictTone = (v?: string | null) =>
  v === 'MATCH' || v === 'VALID' ? 'green' : v === 'DELTA_SINCE_FULL' || v === 'NO_FULL_SNAPSHOT' ? 'amber' : v ? 'red' : 'gray';

/** CAPTURE_CONTROL.VW_CAPTURE_HEALTH: the daily check from the sap-bdc-medallion-cdc skill. */
function CaptureHealthCard({ refreshKey }: { refreshKey: number }) {
  const health = useAsync(() => api.get<CaptureHealth[]>('/control/health'), [refreshKey]);
  const tasks = useAsync(() => api.get<Array<{ name: string; state: string; schedule: string }>>('/control/tasks'), [refreshKey]);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = async (action: 'cycle' | 'reconcile' | 'validate') => {
    setBusy(action);
    setError(null);
    try {
      const r = await api.post<{ procedure: string; result: string }>(`/control/${action}`);
      setResult(`${r.procedure}: ${r.result}`);
      await health.reload();
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="Capture health (CAPTURE_CONTROL)" actions={<>
      <Button variant="secondary" onClick={() => call('cycle')} busy={busy === 'cycle'}><Activity className="h-3.5 w-3.5" />Capture cycle</Button>
      <Button variant="secondary" onClick={() => call('validate')} busy={busy === 'validate'}><ShieldCheck className="h-3.5 w-3.5" />Validate</Button>
      <Button variant="secondary" onClick={() => call('reconcile')} busy={busy === 'reconcile'}><Scale className="h-3.5 w-3.5" />Reconcile</Button>
    </>}>
      <ErrorBox error={error ?? health.error} />
      {result && <p className="mb-3 font-mono text-xs text-emerald-800">{result}</p>}
      {health.loading && !health.data ? <Spinner /> : health.data?.length ? (
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
            <th className="py-2">Object</th><th>Class</th><th>Last poll</th><th className="text-right">Minutes since load</th>
            <th className="text-right">Last full (SAP)</th><th className="text-right">Silver</th><th className="text-right">Gold</th>
            <th className="pl-4">Reconcile</th><th>Metadata</th>
          </tr></thead>
          <tbody>
            {health.data.map((h) => (
              <tr key={h.object_name} className="border-b border-gray-50">
                <td className="py-1.5 font-mono font-semibold text-sf-deeper">{h.object_name}</td>
                <td className="text-xs">{h.object_class}</td>
                <td className="text-xs">{h.last_run_status ?? '-'}</td>
                <td className="text-right text-xs">{fmt(h.minutes_since_last_load)}</td>
                <td className="text-right">{fmt(h.last_full_rows)}</td>
                <td className="text-right">{fmt(h.silver_rows)}</td>
                <td className="text-right">{fmt(h.gold_rows)}</td>
                <td className="pl-4" title={h.new_since_full ? `${h.new_since_full} live rows delivered after the last full run` : ''}>
                  <Badge tone={verdictTone(h.reconcile_verdict)}>{h.reconcile_verdict ?? 'not run'}</Badge></td>
                <td title={h.missing_columns ?? ''}><Badge tone={verdictTone(h.metadata_verdict)}>{h.metadata_verdict ?? 'not run'}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty>No objects registered yet. Build a model in the Field Mapper.</Empty>}
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-gray-600">
        {(tasks.data ?? []).map((t) => (
          <span key={t.name} className="flex items-center gap-1"><span className="font-mono">{t.name}</span>
            <Badge tone={t.state === 'started' ? 'green' : 'gray'}>{t.state}</Badge><span className="text-gray-400">{t.schedule}</span></span>
        ))}
        <span className="text-gray-400">Tasks are created suspended; resume them in Snowflake when you want scheduled polling (consumes credits).</span>
      </div>
    </Card>
  );
}

export default function Jobs({ selected, select, navigate }: PageProps) {
  const objects = useAsync(() => api.get<ExtractionObject[]>('/objects'));
  const jobs = useAsync(() => api.get<Job[]>('/jobs'));
  const hist = useAsync(() => api.get<Array<Record<string, any>>>(`/history${selected ? `?table=${selected}` : ''}`), [selected]);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [healthKey, setHealthKey] = useState(0);

  const anyRunning = (jobs.data ?? []).some((j) => j.status === 'running');
  // Poll while something is running; refresh history and objects when it finishes.
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(async () => {
      const next = await api.get<Job[]>('/jobs').catch(() => null);
      if (!next) return;
      jobs.setData(next);
      if (!next.some((j) => j.status === 'running')) {
        hist.reload();
        objects.reload();
        setHealthKey((k) => k + 1);
      }
    }, 1500);
    return () => clearInterval(t);
  }, [anyRunning]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async (table: string, mode: 'full' | 'delta') => {
    setStarting(`${table}:${mode}`);
    setError(null);
    try {
      await api.post(`/objects/${table}/run`, { mode });
      await jobs.reload();
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setStarting(null);
    }
  };

  const resetMark = async (table: string) => {
    if (!window.confirm(`Clear the high-water mark of ${table}? The next delta run becomes a full read.`)) return;
    await api.post(`/objects/${table}/reset-mark`).catch((e) => setError(String(e.message)));
    objects.reload();
  };

  const running = (t: string) => (jobs.data ?? []).find((j) => j.table === t && j.status === 'running');
  const latest = (jobs.data ?? [])[0];
  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? objects.error ?? jobs.error} />
      {latest && (
        <div className="grid gap-4 md:grid-cols-5">
          <Stat label="Latest job" value={<span className="font-mono">{latest.table}</span>} hint={<Badge tone={tone(latest.status)}>{latest.mode} - {latest.status}</Badge>} />
          <Stat label="Step" value={<span className="text-sm">{latest.step}</span>} hint={latest.error ?? latest.reconcile} />
          <Stat label="Rows extracted" value={fmt(latest.rowsExtracted)} hint={[latest.distinctKeys != null ? `${fmt(latest.distinctKeys)} distinct keys` : '', latest.readStats ?? ''].filter(Boolean).join(' · ') || undefined} />
          <Stat label="Inserted / updated" value={`${fmt(latest.inserted)} / ${fmt(latest.updated)}`} hint={latest.deleted ? `${fmt(latest.deleted)} deleted` : undefined} />
          <Stat label="Delta window" value={<span className="font-mono text-sm">{latest.lowMark ?? 'full'} {'->'} {latest.highMark ?? '-'}</span>} />
        </div>
      )}

      <CaptureHealthCard refreshKey={healthKey} />

      <Card title="Extraction objects">
        {objects.loading && !objects.data ? <Spinner /> : objects.data?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
              <th className="py-2">Object</th><th>Description</th><th>Delta on</th><th>High-water mark</th><th>Model</th><th />
            </tr></thead>
            <tbody>
              {objects.data.map((o) => {
                const r = running(o.table);
                return (
                  <tr key={o.table} className={`border-b border-gray-50 ${o.table === selected ? 'bg-sky-50/50' : ''}`}>
                    <td className="py-2"><button className="font-mono font-semibold text-sf-deeper hover:underline" onClick={() => select(o.table)}>{o.table}</button></td>
                    <td className="text-gray-700">{o.description}</td>
                    <td className="font-mono">{o.incrementalField ?? '-'}</td>
                    <td className="font-mono">{o.highMark ?? '-'}
                      {o.highMark && <button title="Reset mark" onClick={() => resetMark(o.table)} className="ml-2 text-gray-400 hover:text-gray-700"><RotateCcw className="inline h-3 w-3" /></button>}</td>
                    <td><SchemaBadge status={o.schema?.status} /></td>
                    <td className="space-x-2 text-right">
                      {r ? <Badge tone="blue">{r.step}</Badge> : <>
                        <Button variant="secondary" onClick={() => start(o.table, 'full')} busy={starting === `${o.table}:full`}
                          disabled={o.schema?.status === 'differs'} title="Reads every row; removes rows deleted in SAP when unfiltered">Full load</Button>
                        <Button onClick={() => start(o.table, 'delta')} busy={starting === `${o.table}:delta`}
                          disabled={o.schema?.status === 'differs' || !o.incrementalField}
                          title={o.incrementalField ? `Rows with ${o.incrementalField} >= mark` : 'Set an incremental field in the Field Mapper'}><Play className="h-3.5 w-3.5" />Delta</Button>
                      </>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty>No extraction objects. <button className="text-sf-dark underline" onClick={() => navigate('catalog')}>Add one</button>.</Empty>}
      </Card>

      <Card title={`Load history${selected ? ` - ${selected}` : ''} (RAW.LOAD_LOG)`} actions={<Button variant="secondary" onClick={hist.reload}>Refresh</Button>}>
        {hist.loading && !hist.data ? <Spinner /> : hist.data?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
              <th className="py-2">Merged</th><th>Table</th><th>Mode</th><th>Status</th><th className="text-right">Extracted</th>
              <th className="text-right">Distinct keys</th><th className="text-right">Inserted</th><th className="text-right">Updated</th>
              <th className="text-right">Deleted</th><th className="pl-6">Window</th><th>Source</th>
            </tr></thead>
            <tbody>
              {hist.data.map((h) => (
                <tr key={`${h.run_id}-${h.merged_at}`} className="border-b border-gray-50" title={h.message ?? ''}>
                  <td className="py-1.5 text-xs">{new Date(h.merged_at).toLocaleString()}</td>
                  <td className="font-mono">{h.sap_table}</td>
                  <td>{h.mode ?? '-'}</td>
                  <td><Badge tone={tone(h.status ?? 'succeeded')}>{h.status ?? 'succeeded'}</Badge></td>
                  <td className="text-right">{fmt(h.rows_extracted ?? h.rows_copied)}</td>
                  <td className="text-right">{fmt(h.distinct_keys)}</td>
                  <td className="text-right">{fmt(h.rows_inserted)}</td>
                  <td className="text-right">{fmt(h.rows_updated)}</td>
                  <td className="text-right">{fmt(h.rows_deleted)}</td>
                  <td className="pl-6 font-mono text-xs">{h.low_mark ?? (h.mode ? 'full' : '-')} {h.high_mark ? `-> ${h.high_mark}` : ''}</td>
                  <td className="text-xs text-gray-500">{h.source ?? 'local-run'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No loads yet.</Empty>}
      </Card>
    </div>
  );
}
