import { useState } from 'react';
import type { PageProps } from '@/App';
import { Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { fmt } from '@/lib/utils';

type Col = { column_name: string; data_type: string; comment: string | null };

export default function DataPreview({ selected }: PageProps) {
  const [limit, setLimit] = useState(100);
  const [showRaw, setShowRaw] = useState(false);
  const data = useAsync(() => (selected ? api.get<{ rows: Array<Record<string, unknown>>; total: number; deleted: number; raw: number; source: string }>(`/data/${selected}?limit=${limit}`) : Promise.resolve(null)), [selected, limit]);
  const cols = useAsync(() => (selected ? api.get<Col[]>(`/data/${selected}/columns`) : Promise.resolve([])), [selected]);

  if (!selected) return <Empty>Select an object first.</Empty>;
  const columns = (cols.data ?? []).filter((c) => showRaw || !['SAP_RUN_ID', 'SAP_LOADED_AT'].includes(c.column_name));
  const decoded = columns.filter((c) => c.column_name.endsWith('_DESC')).length;
  return (
    <div className="space-y-6">
      <ErrorBox error={data.error ?? cols.error} />
      <div className="grid gap-4 md:grid-cols-5">
        <Stat label="Gold table" value={<span className="font-mono text-base">GOLD.DT_{selected}</span>} hint="incremental dynamic table" />
        <Stat label="Rows in Gold" value={fmt(data.data?.total)} hint={`${fmt(data.data?.raw)} rows landed in RAW`} />
        <Stat label="Deleted in SAP" value={fmt(data.data?.deleted)} hint="tombstoned in Silver, excluded from Gold" />
        <Stat label="Columns" value={columns.length} hint="hover a header for its DDIC description" />
        <Stat label="Decoded columns" value={decoded} hint="from DD07L / DD07T" />
      </div>
      <Card title="Gold: business names and decoded values" actions={<>
        <label className="flex items-center gap-1 text-xs text-gray-600"><input type="checkbox" checked={showRaw} onChange={(e) => setShowRaw(e.target.checked)} />load columns</label>
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="rounded border border-gray-300 px-2 py-1 text-sm">
          {[50, 100, 500, 1000].map((n) => <option key={n} value={n}>{n} rows</option>)}
        </select>
        <Button variant="secondary" onClick={() => { data.reload(); cols.reload(); }}>Refresh</Button>
      </>}>
        {data.loading && !data.data ? <Spinner /> : data.data?.rows.length ? (
          <div className="max-h-[600px] overflow-auto">
            <table className="text-xs">
              <thead className="sticky top-0 bg-white"><tr className="border-b text-left">
                {columns.map((c) => (
                  <th key={c.column_name} title={c.comment ?? ''} className={`cursor-help whitespace-nowrap px-2 py-1.5 font-semibold ${c.column_name.endsWith('_DESC') ? 'text-emerald-700' : 'text-sf-deeper'}`}>
                    {c.column_name}
                    <div className="max-w-[220px] truncate font-normal text-gray-400">{c.comment?.replace(/\s*\[SAP .*$/, '')}</div>
                  </th>
                ))}
              </tr></thead>
              <tbody>
                {data.data.rows.map((r, i) => (
                  <tr key={i} className="border-b border-gray-50 hover:bg-sky-50/40">
                    {columns.map((c) => {
                      const v = r[c.column_name.toLowerCase()];
                      return <td key={c.column_name} className={`whitespace-nowrap px-2 py-1 ${c.column_name.endsWith('_DESC') ? 'text-emerald-800' : 'font-mono'}`}>{v === null || v === undefined ? '' : String(v)}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <Empty>No rows yet. Run a load on the Extraction Jobs page.</Empty>}
      </Card>
    </div>
  );
}
