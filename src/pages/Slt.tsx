import { RefreshCw } from 'lucide-react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';

type MassTransfer = { id: string; description: string; active: boolean; subproject: string; kind: string; tables: number; loaded: number; failed: number; inProcess: number };
type SltTable = { mtId: string; table: string; target: string; triggerState: string; failed: boolean; inProcess: boolean; lastAction: string; lastActionAt: string; lastStatus: string };
type Status = {
  readAt: string; configurations: Array<Record<string, string>>; massTransfers: MassTransfer[]; tables: SltTable[];
  loggingTables: Array<{ table: string; backlogRows: number | null; error?: string }>; verdict: string;
};
const ts = (s: string) => (s.length >= 12 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}` : s || '-');

export default function Slt() {
  const st = useAsync(() => api.get<Status>('/slt/status'));
  const d = st.data;
  const slt = d?.massTransfers.filter((m) => m.kind === 'SLT replication') ?? [];
  const backlog = d?.loggingTables.reduce((a, l) => a + (l.backlogRows ?? 0), 0) ?? 0;
  return (
    <div className="space-y-6">
      <ErrorBox error={st.error} />
      {st.loading && !d ? <Spinner label="Reading SLT configuration from SAP over RFC" /> : d && (
        <>
          <div className={`rounded-lg border px-4 py-3 text-sm ${slt.length || d.configurations.length ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
            {d.verdict}
          </div>
          <div className="grid gap-4 md:grid-cols-4">
            <Stat label="SLT configurations" value={d.configurations.length} hint="IUUC_REPL_HDR" />
            <Stat label="Tables in replication" value={d.tables.length} hint={`${d.tables.filter((t) => t.failed).length} failed`} />
            <Stat label="Logging tables" value={d.loggingTables.length} hint="/1CADMC/* change capture" />
            <Stat label="Unprocessed changes" value={backlog.toLocaleString()} hint="rows waiting in logging tables" />
          </div>

          <Card title="Mass transfers (DMC_MT_HEADER)" actions={<Button variant="secondary" onClick={() => st.reload()} busy={st.loading}><RefreshCw className="h-3.5 w-3.5" />Re-read SAP</Button>}>
            {d.massTransfers.length ? (
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">ID</th><th>Description</th><th>Kind</th><th>Active</th><th className="text-right">Tables</th><th className="text-right">Loaded</th><th className="text-right">Failed</th><th className="pl-4">Subproject</th></tr></thead>
                <tbody>{d.massTransfers.map((m) => (
                  <tr key={m.id} className="border-b border-gray-50">
                    <td className="py-1.5 font-mono text-xs">{m.id}</td><td className="text-xs">{m.description}</td>
                    <td><Badge tone={m.kind === 'SLT replication' ? 'blue' : 'gray'}>{m.kind}</Badge></td>
                    <td className="text-xs">{m.active ? 'yes' : 'no'}</td><td className="text-right text-xs">{m.tables}</td>
                    <td className="text-right text-xs">{m.loaded}</td><td className="text-right text-xs">{m.failed}</td>
                    <td className="pl-4 font-mono text-xs text-gray-500">{m.subproject}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>No mass transfers.</Empty>}
            <p className="mt-2 text-xs text-gray-500">SLT and the S/4HANA Migration Cockpit share the DMC framework; an ID counts as SLT only when the IUUC replication tables reference it.</p>
          </Card>

          <Card title="Replicated tables (IUUC_TABLES, IUUC_REPL_TABSTG, IUUC_RS_ORDER)">
            {d.tables.length ? (
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">MT</th><th>SAP table</th><th>Target</th><th>Trigger</th><th>Last action</th><th>At</th><th>State</th></tr></thead>
                <tbody>{d.tables.map((t) => (
                  <tr key={`${t.mtId}${t.table}`} className="border-b border-gray-50">
                    <td className="py-1.5 font-mono text-xs">{t.mtId}</td><td className="font-mono text-xs font-semibold">{t.table}</td>
                    <td className="font-mono text-xs">{t.target || '-'}</td><td className="text-xs">{t.triggerState || '-'}</td>
                    <td className="text-xs">{t.lastAction || '-'}</td><td className="text-xs">{ts(t.lastActionAt)}</td>
                    <td>{t.failed ? <Badge tone="red">failed</Badge> : t.inProcess ? <Badge tone="amber">in process</Badge> : <Badge tone="green">ok</Badge>}</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <Empty>No tables are set up for SLT replication on this system.</Empty>}
          </Card>

          {d.loggingTables.length > 0 && (
            <Card title="Logging tables (/1CADMC/*)">
              <table className="w-full text-sm">
                <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Logging table</th><th className="text-right">Unprocessed rows</th><th className="pl-4">Note</th></tr></thead>
                <tbody>{d.loggingTables.map((l) => (
                  <tr key={l.table} className="border-b border-gray-50"><td className="py-1.5 font-mono text-xs">{l.table}</td>
                    <td className="text-right text-xs">{l.backlogRows?.toLocaleString() ?? '-'}</td><td className="pl-4 text-xs text-gray-500">{l.error ?? ''}</td></tr>
                ))}</tbody>
              </table>
            </Card>
          )}

          <Card title="How this relates to Snowflake">
            <ul className="list-disc space-y-1 pl-5 text-xs text-gray-700">
              <li>This page is read-only: it never starts, stops or changes replication, and never reads change rows out of logging tables. SLT's own jobs empty those tables, so a second reader would race with SLT and miss changes.</li>
              <li>To use SLT as the change feed into Snowflake, configure SLT (LTRC) with a target that delivers to Snowflake; confirm the target type and licensing with SAP for the specific landscape.</li>
              <li>SLT as an ODP provider for third-party tools is restricted by SAP Note 3255746, as for extractors.</li>
              <li>Without SLT, the app's direct table and CDS reads with date-based delta remain the extraction path.</li>
            </ul>
            <p className="mt-2 text-xs text-gray-400">Read from SAP at {new Date(d.readAt).toLocaleString()}.</p>
          </Card>
        </>
      )}
    </div>
  );
}
