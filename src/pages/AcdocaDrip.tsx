import { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, RotateCcw, Send, Workflow } from 'lucide-react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';

type Settings = { intervalSec: number; reversePct: number; minAmount: number; maxAmount: number; captureEvery: number };
type Status = {
  running: boolean; startedAt: string | null; settings: Settings; posted: number; reversed: number; failed: number;
  captures: number; lastError: string | null; lastAction: string | null;
  bridge: { enabled?: boolean; compCode?: string; glDebit?: string; glCredit?: string; maxAmount?: number; maxPerHour?: number; error?: string };
  captureJob: { id: string; status: string; step: string; rowsExtracted?: number; inserted?: number; updated?: number; error?: string } | null;
};
type Row = Record<string, string | number | boolean | null>;
type Recon = { summary: Row[]; rows: Row[]; note?: string };
type Truth = { rows: number; documents: number; flaggedReversed: number; reversing: number };

const TONE: Record<string, 'green' | 'amber' | 'red' | 'blue'> = {
  'IN SYNC': 'green', 'INSERT NOT YET CAPTURED': 'amber', 'UPDATE NOT YET CAPTURED': 'amber',
  'ROW COUNT MISMATCH': 'red', 'UNEXPECTED REVERSAL FLAG': 'red',
};
const at = (v: unknown) => (v ? String(v).replace('T', ' ').slice(0, 19) : '-');

export default function AcdocaDrip() {
  const st = useAsync(() => api.get<Status>('/drip/status'));
  const rec = useAsync(() => api.get<Recon>('/drip/recon'));
  const log = useAsync(() => api.get<Row[]>('/drip/log?limit=50'));
  const [truth, setTruth] = useState<Truth | null>(null);
  const [form, setForm] = useState<Settings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const s = st.data;
  useEffect(() => { if (s && !form) setForm(s.settings); }, [s, form]);
  useEffect(() => {
    const t = setInterval(() => { st.reload(); log.reload(); }, 5000);
    return () => clearInterval(t);
  }, []);

  const act = async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name); setErr(null);
    try { await fn(); } catch (e) { setErr(String((e as Error).message)); }
    setBusy(null); st.reload(); log.reload(); rec.reload();
  };
  const writesOn = s?.bridge?.enabled === true;
  const num = (k: keyof Settings) => (
    <label className="text-xs text-gray-600">{({ intervalSec: 'Every (s)', reversePct: 'Reverse %', minAmount: 'Min amount', maxAmount: 'Max amount', captureEvery: 'Capture every N actions' })[k]}
      <input type="number" className="mt-1 block w-28 rounded border px-2 py-1 text-sm" value={form?.[k] ?? ''}
        onChange={(e) => form && setForm({ ...form, [k]: Number(e.target.value) })} disabled={s?.running} />
    </label>
  );

  return (
    <div className="space-y-6">
      <ErrorBox error={st.error || err} />
      <div className={`rounded-lg border px-4 py-3 text-sm ${writesOn ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
        {writesOn
          ? <>Writes to SAP are <b>on</b>: real test documents in company code <b>{s?.bridge.compCode}</b> (G/L {s?.bridge.glDebit} / {s?.bridge.glCredit}, type SA, text CDC-DRIP), at most {s?.bridge.maxAmount} each and {s?.bridge.maxPerHour} per hour. Reversals update the original ACDOCA rows (XREVERSED, AWREF_REV); nothing is ever deleted.</>
          : <>Writes to SAP are <b>off</b>. Set <code>BRIDGE_FI_WRITE=on</code> in <code>server/.env</code> and run <code>npm run bridge</code> to enable the drip feed. {s?.bridge?.error}</>}
      </div>

      {st.loading && !s ? <Spinner label="Reading drip status" /> : s && (
        <div className="grid gap-4 md:grid-cols-5">
          <Stat label="Status" value={s.running ? <Badge tone="green">running</Badge> : <Badge tone="gray">stopped</Badge>} hint={s.startedAt ? `since ${at(s.startedAt)}` : undefined} />
          <Stat label="Documents posted" value={s.posted} hint="inserts: 4 ACDOCA rows each" />
          <Stat label="Reversals" value={s.reversed} hint="4 inserts + 4 updates each" />
          <Stat label="Failed" value={s.failed} hint={s.lastError ?? undefined} />
          <Stat label="Captures" value={s.captures} hint={s.captureJob ? `${s.captureJob.status}: ${s.captureJob.step}` : 'none yet'} />
        </div>
      )}

      <Card title="Drip feed" actions={<Workflow className="h-4 w-4 text-gray-400" />}>
        <div className="flex flex-wrap items-end gap-4">
          {num('intervalSec')}{num('reversePct')}{num('minAmount')}{num('maxAmount')}{num('captureEvery')}
          {s?.running
            ? <Button variant="secondary" onClick={() => act('stop', () => api.post('/drip/stop'))} busy={busy === 'stop'}><Pause className="h-3.5 w-3.5" />Stop</Button>
            : <Button onClick={() => act('start', () => api.post('/drip/start', form))} busy={busy === 'start'} disabled={!writesOn}><Play className="h-3.5 w-3.5" />Start</Button>}
          <Button variant="secondary" onClick={() => act('post', () => api.post('/drip/post'))} busy={busy === 'post'} disabled={!writesOn}><Send className="h-3.5 w-3.5" />Post one</Button>
          <Button variant="secondary" onClick={() => act('reverse', () => api.post('/drip/reverse'))} busy={busy === 'reverse'} disabled={!writesOn}><RotateCcw className="h-3.5 w-3.5" />Reverse oldest</Button>
          <Button variant="secondary" onClick={() => act('capture', () => api.post('/drip/capture'))} busy={busy === 'capture'}><RefreshCw className="h-3.5 w-3.5" />Capture now</Button>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Each action posts or reverses one document; every Nth action runs a capture (filtered full read of the CDC-DRIP slice of ACDOCA into RAW, then
          SP_CAPTURE_CYCLE). Full reads are deliberate: a reversal updates rows without changing their TIMESTAMP, so a timestamp delta would miss it.
          {s?.lastAction && <> Last: <b>{s.lastAction}</b>.</>}
        </p>
      </Card>

      <Card title="Reconciliation: drip log vs SILVER.DT_ACDOCA" actions={<>
        <Button variant="secondary" onClick={() => act('truth', async () => setTruth(await api.get<Truth>('/drip/sap')))} busy={busy === 'truth'}>Read SAP now</Button>
        <Button variant="secondary" onClick={() => rec.reload()} busy={rec.loading}><RefreshCw className="h-3.5 w-3.5" />Refresh</Button></>}>
        <ErrorBox error={rec.error} />
        {truth && <p className="mb-3 text-sm">SAP holds <b>{truth.rows}</b> drip rows in <b>{truth.documents}</b> documents: <b>{truth.flaggedReversed}</b> flagged reversed, <b>{truth.reversing}</b> reversing.</p>}
        {rec.data?.note ? <Empty>{rec.data.note}</Empty> : rec.data && (
          <>
            <div className="mb-3 flex flex-wrap gap-2">{rec.data.summary.map((x) => (
              <Badge key={String(x.verdict)} tone={TONE[String(x.verdict)] ?? 'gray'}>
                {String(x.verdict)}: {String(x.docs)}{x.median_insert_s != null ? ` · insert p50 ${x.median_insert_s}s` : ''}{x.median_update_s != null ? ` · update p50 ${x.median_update_s}s` : ''}
              </Badge>))}</div>
            {rec.data.rows.length ? (
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Document</th><th>Action</th><th>Of</th><th className="text-right">Amount</th><th>Acted</th><th className="text-right">Rows</th><th className="text-right">Flagged</th><th className="text-right">Insert lag</th><th className="text-right">Update lag</th><th className="pl-3">Verdict</th></tr></thead>
                <tbody>{rec.data.rows.map((r) => (
                  <tr key={`${r.gjahr}${r.belnr}`} className="border-b border-gray-50">
                    <td className="py-1.5 font-mono text-xs">{String(r.belnr)}/{String(r.gjahr)}</td><td className="text-xs">{String(r.action)}</td>
                    <td className="font-mono text-xs">{r.ref_belnr ? String(r.ref_belnr) : ''}</td><td className="text-right text-xs">{r.amount != null ? Number(r.amount).toFixed(2) : ''}</td>
                    <td className="text-xs">{at(r.acted_at)}</td><td className="text-right text-xs">{String(r.rows_in_silver)}/{String(r.expected_rows)}</td>
                    <td className="text-right text-xs">{String(r.rows_flagged)}/{String(r.expected_flagged)}</td>
                    <td className="text-right text-xs">{r.insert_latency_s != null ? `${r.insert_latency_s}s` : '-'}</td>
                    <td className="text-right text-xs">{r.update_latency_s != null ? `${r.update_latency_s}s` : '-'}</td>
                    <td className="pl-3"><Badge tone={TONE[String(r.verdict)] ?? 'gray'}>{String(r.verdict)}</Badge></td>
                  </tr>))}</tbody>
              </table>
            ) : <Empty>No drip documents logged yet.</Empty>}
          </>
        )}
        <p className="mt-2 text-xs text-gray-500">Expected state comes from CDC_TEST.DRIP_LOG; current state from SILVER.DT_ACDOCA; latency from the first landed copy in BRONZE.V_ACDOCA. When the BDC Journal Entry data product is shared, point the same comparison at its dynamic table and stream.</p>
      </Card>

      <Card title="Drip log (CDC_TEST.DRIP_LOG)">
        {log.data?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">At</th><th>Action</th><th>Document</th><th>Of</th><th className="text-right">Amount</th><th>OK</th><th>SAP message</th></tr></thead>
            <tbody>{log.data.map((r) => (
              <tr key={String(r.action_id)} className="border-b border-gray-50">
                <td className="py-1.5 text-xs">{at(r.acted_at)}</td><td className="text-xs">{String(r.action)}</td>
                <td className="font-mono text-xs">{r.belnr ? String(r.belnr) : '-'}</td><td className="font-mono text-xs">{r.ref_belnr ? String(r.ref_belnr) : ''}</td>
                <td className="text-right text-xs">{r.amount != null ? Number(r.amount).toFixed(2) : ''}</td>
                <td>{r.ok ? <Badge tone="green">yes</Badge> : <Badge tone="red">no</Badge>}</td>
                <td className="max-w-md truncate text-xs text-gray-600" title={String(r.message ?? '')}>{String(r.message ?? '')}</td>
              </tr>))}</tbody>
          </table>
        ) : <Empty>Nothing logged yet.</Empty>}
      </Card>
    </div>
  );
}
