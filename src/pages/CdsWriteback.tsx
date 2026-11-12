import { useEffect, useState } from 'react';
import { ArrowRight, FlaskConical, RefreshCw, Search } from 'lucide-react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn } from '@/lib/utils';

type SapObj = { OBJECT: string; OBJ_NAME: string; DEVCLASS: string } | null;
type Field = { field: string; element: string; label: string; type: string; length: number; check?: { table: string; field: string } };
type Scenario = {
  id: string; title: string; readView: string; key: string; keyElement: string; display: Array<{ field: string; label: string }>;
  editable: Field[]; bo: string; entity: string; service: string; servicePath: string; bapi: string;
  auth: Array<{ object: string; fields: string; meaning: string }>;
  sap: { readView: SapObj; bo: SapObj; service: SapObj };
};
type Finding = { field: string; level: 'ok' | 'error' | 'conflict'; message: string };
type Result = {
  requestId: string; status: string; sentToSap: false; findings: Finding[]; bapi: string; eml: string;
  odata: { protocol: string; steps: Array<{ method: string; url: string; headers: Record<string, string>; body?: unknown; purpose: string }> };
  auth: Scenario['auth']; timeline: Array<{ step: string; state: string }>;
};
type Row = Record<string, string>;

const tone = (l: Finding['level']) => (l === 'ok' ? 'green' : l === 'conflict' ? 'amber' : 'red');

function SapBadge({ o, label }: { o: SapObj; label: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-gray-500">{label}</div>
      <div className="truncate font-mono text-sm font-semibold text-sf-deeper">{o?.OBJ_NAME ?? '-'}</div>
      <div title={o ? `package ${o.DEVCLASS}` : undefined}>{o ? <Badge tone="green">{o.OBJECT} in SAP</Badge> : <Badge tone="red">not in SAP</Badge>}</div>
    </div>
  );
}

export default function CdsWriteback() {
  const scen = useAsync(() => api.get<Scenario[]>('/cds-writeback/scenarios'));
  const log = useAsync(() => api.get<Row[]>('/cds-writeback/log'));
  const [id, setId] = useState('salesorder');
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  const rows = useAsync(() => api.get<Row[]>(`/cds-writeback/${id}/rows?q=${encodeURIComponent(q)}`), [id, q]);
  const [sel, setSel] = useState<Row | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const s = scen.data?.find((x) => x.id === id);

  useEffect(() => { setSel(null); setResult(null); setEdit({}); }, [id]);
  const pick = (r: Row) => {
    setSel(r); setResult(null);
    setEdit(Object.fromEntries((s?.editable ?? []).map((f) => [f.field, r[f.field] ?? ''])));
  };
  const changed = s && sel ? s.editable.filter((f) => (edit[f.field] ?? '') !== (sel[f.field] ?? '')) : [];

  const run = async () => {
    if (!s || !sel) return;
    setBusy(true); setError(null);
    try {
      const r = await api.post<Result>(`/cds-writeback/${id}/simulate`, {
        key: sel[s.key],
        before: Object.fromEntries(changed.map((f) => [f.field, sel[f.field] ?? ''])),
        changes: Object.fromEntries(changed.map((f) => [f.field, edit[f.field] ?? ''])),
      });
      setResult(r);
      log.reload();
    } catch (e) { setError(String((e as Error).message)); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? scen.error ?? rows.error} />

      {scen.loading && !scen.data ? <Spinner label="Checking write paths in SAP (TADIR)" /> : (
        <div className="grid gap-4 md:grid-cols-3">
          {scen.data?.map((x) => (
            <button key={x.id} onClick={() => setId(x.id)}
              className={cn('rounded-xl border bg-white p-4 text-left transition', x.id === id ? 'border-sf-primary ring-2 ring-sf-primary/30' : 'border-gray-200 hover:border-sf-primary/50')}>
              <div className="mb-3 font-semibold text-sf-deeper">{x.title}</div>
              <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-2">
                <SapBadge o={x.sap.readView} label="CDS view (read)" />
                <ArrowRight className="mt-5 h-4 w-4 text-gray-400" />
                <SapBadge o={x.sap.bo} label="RAP BO (write)" />
                <ArrowRight className="mt-5 h-4 w-4 text-gray-400" />
                <SapBadge o={x.sap.service} label="API" />
              </div>
            </button>
          ))}
        </div>
      )}

      {s && (
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-3" title={`${s.readView}: live rows from SAP`} actions={<form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); setQ(term); }}>
            <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder={`${s.keyElement} contains`} className="w-48 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
            <Button variant="secondary"><Search className="h-3.5 w-3.5" /></Button>
            <Button variant="secondary" onClick={() => rows.reload()}><RefreshCw className="h-3.5 w-3.5" /></Button></form>}>
            {rows.loading && !rows.data ? <Spinner label={`Reading ${s.readView} over RFC`} /> : !rows.data?.length ? <Empty>No rows.</Empty> : (
              <div className="max-h-[460px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500">
                    <th className="py-2">{s.keyElement}</th>{s.display.map((d) => <th key={d.field}>{d.label}</th>)}
                    {s.editable.map((f) => <th key={f.field} className="text-sf-dark">{f.label}</th>)}</tr></thead>
                  <tbody>{rows.data.map((r) => (
                    <tr key={r[s.key]} onClick={() => pick(r)}
                      className={cn('cursor-pointer border-b border-gray-100 hover:bg-sky-50', sel?.[s.key] === r[s.key] && 'bg-sky-100')}>
                      <td className="py-1.5 font-mono">{r[s.key]}</td>{s.display.map((d) => <td key={d.field}>{r[d.field]}</td>)}
                      {s.editable.map((f) => <td key={f.field} className="font-mono text-xs">{r[f.field] || '-'}</td>)}</tr>))}</tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="lg:col-span-2" title={sel ? `Edit ${s.keyElement} ${sel[s.key]}` : 'Edit'}
            actions={sel && <Button onClick={run} busy={busy} disabled={!changed.length}><FlaskConical className="h-3.5 w-3.5" />Simulate write-back</Button>}>
            {!sel ? <Empty>Pick a row. Only the fields the business object allows to change are editable.</Empty> : (
              <div className="space-y-3">
                {s.editable.map((f) => {
                  const fd = result?.findings.find((x) => x.field === f.field);
                  return (
                    <label key={f.field} className="block text-sm">
                      <span className="mb-1 flex items-center justify-between">
                        <span className="font-medium text-sf-deeper">{f.label} <span className="font-mono text-xs text-gray-500">{f.element}</span></span>
                        <span className="text-xs text-gray-500">{f.check ? `checked in ${f.check.table}` : f.type === 'date' ? 'YYYYMMDD' : f.type === 'quan' ? 'number' : `CHAR ${f.length}`}</span>
                      </span>
                      <input value={edit[f.field] ?? ''} onChange={(e) => setEdit({ ...edit, [f.field]: e.target.value })}
                        className={cn('w-full rounded-lg border px-2 py-1.5 font-mono text-sm', (edit[f.field] ?? '') !== (sel[f.field] ?? '') ? 'border-sf-primary bg-sky-50' : 'border-gray-300')} />
                      <span className="mt-0.5 block text-xs text-gray-500">in SAP now: {sel[f.field] || '(blank)'}</span>
                      {fd && <span className="mt-1 block"><Badge tone={tone(fd.level)}>{fd.level}</Badge> <span className="text-xs">{fd.message}</span></span>}
                    </label>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {result && s && (
        <>
          <div className="grid gap-4 md:grid-cols-4">
            <Stat label="Result" value={<span className={result.status === 'SIMULATED' ? 'text-emerald-700' : 'text-red-600'}>{result.status}</span>} hint="sent to SAP: no" />
            <Stat label="Checks passed" value={`${result.findings.filter((f) => f.level === 'ok').length} / ${result.findings.length}`} hint="live against SAP" />
            <Stat label="Business object" value={<span className="font-mono text-base">{s.bo}</span>} hint={s.service} />
            <Stat label="Request" value={<span className="font-mono text-xs">{result.requestId.slice(0, 8)}</span>} hint="SAP_META.CDS_WRITEBACK_LOG" />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Card title="What would happen">
              <ol className="space-y-2 text-sm">{result.timeline.map((t, i) => (
                <li key={i} className="flex items-center justify-between gap-3 border-b border-gray-100 pb-2">
                  <span><span className="mr-2 text-gray-400">{i + 1}.</span>{t.step}</span>
                  <Badge tone={t.state.startsWith('done') ? 'green' : t.state === 'conflict' ? 'amber' : t.state === 'skipped' ? 'gray' : 'blue'}>{t.state}</Badge>
                </li>))}</ol>
              <div className="mt-4 text-xs uppercase tracking-wide text-gray-500">Authorizations SAP would check for the calling user</div>
              <table className="mt-1 w-full text-sm"><tbody>{result.auth.map((a) => (
                <tr key={a.object} className="border-b border-gray-100"><td className="py-1 font-mono">{a.object}</td><td className="font-mono text-xs">{a.fields}</td><td className="text-xs text-gray-600">{a.meaning}</td></tr>))}</tbody></table>
            </Card>
            <Card title={`${result.odata.protocol} request (not sent)`}>
              {result.odata.steps.map((st, i) => (
                <div key={i} className="mb-3">
                  <div className="text-xs text-gray-500">{st.purpose}</div>
                  <pre className="mt-1 overflow-auto rounded-lg bg-sf-deeper p-3 text-xs text-sky-100">{`${st.method} ${st.url}\n${Object.entries(st.headers).map(([k, v]) => `${k}: ${v}`).join('\n')}${st.body ? `\n\n${JSON.stringify(st.body, null, 2)}` : ''}`}</pre>
                </div>))}
              <div className="text-xs text-gray-500">Equivalent EML inside SAP (custom RFC wrapper) · classic alternative: {result.bapi}</div>
              <pre className="mt-1 overflow-auto rounded-lg bg-gray-900 p-3 text-xs text-gray-100">{result.eml}</pre>
            </Card>
          </div>
        </>
      )}

      <Card title="Write-back requests (SAP_META.CDS_WRITEBACK_LOG)" actions={<Button variant="secondary" onClick={() => log.reload()}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button>}>
        {!log.data?.length ? <Empty>No requests yet.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">When</th><th>Business object</th><th>Key</th><th>Changes</th><th>Status</th><th>By</th></tr></thead>
            <tbody>{log.data.map((r) => (
              <tr key={r.request_id} className="border-b border-gray-100">
                <td className="py-1.5 text-xs">{String(r.requested_at).slice(0, 19).replace('T', ' ')}</td>
                <td className="font-mono text-xs">{r.business_object}</td><td className="font-mono">{r.object_key}</td>
                <td className="font-mono text-xs">{typeof r.changes === 'string' ? r.changes : JSON.stringify(r.changes)}</td>
                <td><Badge tone={r.status === 'SIMULATED' ? 'green' : 'red'}>{r.status}</Badge></td><td className="text-xs">{r.requested_by}</td></tr>))}</tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
