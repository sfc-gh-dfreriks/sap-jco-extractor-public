import { useState } from 'react';
import type { PageProps } from '@/App';
import { RefreshCw } from 'lucide-react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn, fmt } from '@/lib/utils';

type Summary = { dd: Array<{ table: string; rows: number }>; tables: Array<Record<string, any>> };
type Sql = Record<'10_control' | '20_bronze' | '30_silver' | '40_gold' | '50_ops', string>;

const DD_INFO: Record<string, string> = {
  DD02L: 'Tables', DD02T: 'Table texts', DD03L: 'Table fields', DD03T: 'Field texts (no data element)',
  DD04L: 'Data elements', DD04T: 'Data element texts', DD01L: 'Domains', DD01T: 'Domain texts',
  DD07L: 'Domain fixed values', DD07T: 'Fixed value texts',
  ROOSOURCE: 'Extractors (DataSources)', ROOSFIELD: 'Extractor fields', RODSAPPL: 'Extractor app components', RODSAPPLT: 'App component texts',
};
const EXTRACTOR_TABLES = ['ROOSOURCE', 'ROOSFIELD', 'RODSAPPL', 'RODSAPPLT'];
type ExtractorSummary = { tables: Array<{ table: string; rows: number; extractedAt: string | null }>; status: Array<{ is_active: boolean; datasources: number; delta_capable: number }>; view: string };

export default function Metadata({ selected }: PageProps) {
  const summary = useAsync(() => api.get<Summary>('/meta/summary'));
  const extractors = useAsync(() => api.get<ExtractorSummary>('/meta/extractors'));
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncExtractors = async () => {
    setSyncing(true); setSyncError(null);
    try { await api.post('/meta/extractors/sync'); await Promise.all([extractors.reload(), summary.reload()]); }
    catch (e) { setSyncError(String((e as Error).message)); } finally { setSyncing(false); }
  };
  const [dd, setDd] = useState('DD03L');
  const [tab, setTab] = useState<'dd' | 'sql'>('dd');
  const link = dd.startsWith('DD02') || dd.startsWith('DD03') ? selected ?? '' : '';
  const rows = useAsync(() => api.get<Array<{ link_value: string; v: any }>>(`/meta/dd/${dd}${link ? `?link=${link}` : ''}`), [dd, link]);
  const sql = useAsync(() => (selected ? api.get<Sql>(`/objects/${selected}/sql`) : Promise.resolve(null)), [selected]);

  const cols = rows.data?.length ? Object.keys(rows.data[0].v ?? {}) : [];
  return (
    <div className="space-y-6">
      <ErrorBox error={summary.error ?? rows.error ?? syncError ?? extractors.error} />
      <Card title="Replicated ABAP Dictionary (SAP_META)">
        {summary.loading && !summary.data ? <Spinner /> : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {summary.data?.dd.filter((d) => !EXTRACTOR_TABLES.includes(d.table)).map((d) => (
              <button key={d.table} onClick={() => { setDd(d.table); setTab('dd'); }}
                className={cn('rounded-lg border px-3 py-2 text-left transition', dd === d.table && tab === 'dd' ? 'border-sf-primary bg-sky-50' : 'border-gray-200 hover:border-sf-light')}>
                <div className="font-mono text-sm font-semibold text-sf-deeper">{d.table}</div>
                <div className="text-xs text-gray-500">{DD_INFO[d.table]}</div>
                <div className="mt-1 text-sm">{fmt(d.rows)} rows</div>
              </button>
            ))}
          </div>
        )}
        {summary.data?.tables.length ? (
          <div className="mt-4 flex flex-wrap gap-2 text-xs">
            {summary.data.tables.map((t) => <Badge key={t.tabname} tone={t.tabname === selected ? 'blue' : 'gray'}>{t.tabname}: {t.field_count} fields</Badge>)}
          </div>
        ) : null}
      </Card>

      <Card title="Extractor metadata (BW / ODP DataSources)" actions={
        <Button onClick={syncExtractors} busy={syncing}><RefreshCw className="h-3.5 w-3.5" />Sync from SAP</Button>}>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {EXTRACTOR_TABLES.map((t) => {
            const s = extractors.data?.tables.find((x) => x.table === t);
            return (
              <button key={t} onClick={() => { setDd(t); setTab('dd'); }}
                className={cn('rounded-lg border px-3 py-2 text-left transition', dd === t && tab === 'dd' ? 'border-sf-primary bg-sky-50' : 'border-gray-200 hover:border-sf-light')}>
                <div className="font-mono text-sm font-semibold text-sf-deeper">{t}</div>
                <div className="text-xs text-gray-500">{DD_INFO[t]}</div>
                <div className="mt-1 text-sm">{s ? `${fmt(s.rows)} rows` : '…'}</div>
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-gray-500">
          {(extractors.data?.status ?? []).map((s) => `${fmt(s.datasources)} ${s.is_active ? 'active' : 'delivered only'} (${fmt(s.delta_capable)} delta-capable)`).join(' · ') || 'Not synced yet.'}
          {' '}One row per DataSource with texts and field counts: <span className="font-mono">{extractors.data?.view ?? 'SAP_META.V_EXTRACTOR_CATALOG'}</span>.
          Full copy of the four tables, read-only in SAP; RODSAPPLT is the text table for RODSAPPL.
        </p>
      </Card>

      <div className="flex gap-2">
        <button onClick={() => setTab('dd')} className={cn('rounded-lg px-3 py-1.5 text-sm', tab === 'dd' ? 'bg-sf-dark text-white' : 'bg-white ring-1 ring-gray-300')}>Dictionary rows</button>
        <button onClick={() => setTab('sql')} className={cn('rounded-lg px-3 py-1.5 text-sm', tab === 'sql' ? 'bg-sf-dark text-white' : 'bg-white ring-1 ring-gray-300')}>Generated SQL{selected ? ` - ${selected}` : ''}</button>
      </div>

      {tab === 'dd' ? (
        <Card title={`${dd} - ${DD_INFO[dd]}${link ? ` for ${link}` : ''}`}>
          {rows.loading && !rows.data ? <Spinner /> : rows.data?.length ? (
            <div className="max-h-[520px] overflow-auto">
              <table className="text-xs">
                <thead className="sticky top-0 bg-white"><tr className="border-b text-left uppercase text-gray-500">
                  {cols.map((c) => <th key={c} className="whitespace-nowrap px-2 py-1.5">{c}</th>)}
                </tr></thead>
                <tbody>
                  {rows.data.map((r, i) => (
                    <tr key={i} className="border-b border-gray-50">
                      {cols.map((c) => <td key={c} className="whitespace-nowrap px-2 py-1 font-mono">{String(r.v?.[c] ?? '')}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No {dd} rows{link ? ` for ${link}` : ''}. {dd === 'DD03T' ? 'Every field has a data element, so DD03T is empty.' : 'Add an object in the catalog to replicate its metadata.'}</Empty>}
        </Card>
      ) : !selected ? <Empty>Select an object to see its generated SQL.</Empty> : sql.loading ? <Spinner /> : sql.error ? <ErrorBox error={sql.error} /> : sql.data && (
        <div className="space-y-4">
          {(['20_bronze', '30_silver', '40_gold', '10_control', '50_ops'] as const).map((k) => (
            <Card key={k} title={{ '20_bronze': '20 Bronze: RAW landing + typed view', '30_silver': '30 Silver: incremental dynamic table', '40_gold': '40 Gold: business names + decoded values', '10_control': '10 Control: schemas and CAPTURE_CONTROL tables', '50_ops': '50 Ops: poll, capture cycle, reconcile, validate, suspended tasks' }[k]}>
              <pre className="max-h-80 overflow-auto rounded-lg bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">{sql.data?.[k]}</pre>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
