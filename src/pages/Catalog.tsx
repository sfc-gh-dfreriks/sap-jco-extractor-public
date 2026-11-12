import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import type { PageProps } from '@/App';
import { Badge, Button, Card, Empty, ErrorBox, Spinner } from '@/components/ui';
import { api, type ExtractionObject } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { fmt } from '@/lib/utils';

type SapTable = { TABNAME: string; TABCLASS: string; CONTFLAG: string; DDTEXT: string };

const CLASS: Record<string, string> = { TRANSP: 'Transparent', VIEW: 'View', POOL: 'Pooled', CLUSTER: 'Cluster' };
const DELIVERY: Record<string, string> = { A: 'Application', C: 'Customizing', E: 'Control', G: 'Customizing (protected)', L: 'Temporary', S: 'System', W: 'System (W)' };

export function SchemaBadge({ status }: { status?: string | null }) {
  if (status === 'match') return <Badge tone="green">medallion built</Badge>;
  if (status === 'differs') return <Badge tone="amber">build again</Badge>;
  return <Badge tone="gray">not built</Badge>;
}

export default function Catalog({ select }: PageProps) {
  const [q, setQ] = useState('VBA');
  const [results, setResults] = useState<SapTable[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<string | null>(null);
  const objects = useAsync(() => api.get<ExtractionObject[]>('/objects'));

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      setResults(await api.get<SapTable[]>(`/sap/tables?q=${encodeURIComponent(q)}&limit=100`));
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setSearching(false);
    }
  };

  // Adding an object = replicate its dictionary metadata, then open the mapper on it.
  const add = async (table: string) => {
    setSyncing(table);
    setError(null);
    try {
      await api.post(`/meta/${table}/sync`);
      select(table, 'mapper');
    } catch (e) {
      setError(String((e as Error).message));
    } finally {
      setSyncing(null);
    }
  };

  const saved = new Set((objects.data ?? []).map((o) => o.table));
  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? objects.error} />
      <Card title="Search the ABAP Dictionary (DD02L / DD02T)">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-gray-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()}
              placeholder="Table name prefix, * as wildcard (e.g. VBA, MAR*, /BIC/A*)"
              className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 font-mono text-sm uppercase focus:border-sf-primary focus:outline-none" />
          </div>
          <Button onClick={search} busy={searching} disabled={!q.trim()}>Search</Button>
        </div>
        <div className="mt-4">
          {searching ? <Spinner label="Reading DD02L" /> : results && (results.length === 0 ? <Empty>No tables match.</Empty> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
                <th className="py-2">Table</th><th>Description</th><th>Class</th><th>Delivery</th><th className="text-right" />
              </tr></thead>
              <tbody>
                {results.map((t) => (
                  <tr key={t.TABNAME} className="border-b border-gray-50 hover:bg-sky-50/40">
                    <td className="py-2 font-mono font-semibold text-sf-deeper">{t.TABNAME}</td>
                    <td className="text-gray-700">{t.DDTEXT || <span className="text-gray-400">no text</span>}</td>
                    <td>{CLASS[t.TABCLASS] ?? t.TABCLASS}</td>
                    <td className="text-gray-500">{DELIVERY[t.CONTFLAG] ?? t.CONTFLAG}</td>
                    <td className="text-right">
                      {saved.has(t.TABNAME)
                        ? <Button variant="secondary" onClick={() => select(t.TABNAME, 'mapper')}>Open</Button>
                        : <Button variant="secondary" onClick={() => add(t.TABNAME)} busy={syncing === t.TABNAME} disabled={!!syncing}
                            title="Replicates DD02L/T, DD03L/T, DD04L/T, DD01L/T, DD07L/T for this table"><Plus className="h-3.5 w-3.5" />Add</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
          {syncing && <p className="mt-3 text-xs text-gray-500">Replicating dictionary metadata for {syncing}; wide tables take up to a minute.</p>}
        </div>
      </Card>

      <Card title="Extraction objects" actions={<Button variant="secondary" onClick={objects.reload}>Refresh</Button>}>
        {objects.loading && !objects.data ? <Spinner /> : (objects.data?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
              <th className="py-2">Object</th><th>Description</th><th className="text-right">Fields</th><th className="text-right">Row width</th>
              <th>Delta on</th><th>High-water mark</th><th>Snowflake</th><th />
            </tr></thead>
            <tbody>
              {objects.data.map((o) => (
                <tr key={o.table} className="border-b border-gray-50">
                  <td className="py-2 font-mono font-semibold">{o.table}</td>
                  <td className="text-gray-700">{o.description}</td>
                  <td className="text-right">{fmt(new Set([...o.fields, ...o.keyFields]).size)}</td>
                  <td className="text-right">{o.rowWidth} / 512</td>
                  <td className="font-mono">{o.incrementalField ?? '-'}</td>
                  <td className="font-mono">{o.highMark ?? '-'}</td>
                  <td><SchemaBadge status={o.schema?.status} /></td>
                  <td className="space-x-2 text-right">
                    <Button variant="secondary" onClick={() => select(o.table, 'mapper')}>Edit</Button>
                    <Button onClick={() => select(o.table, 'jobs')}>Run</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>No extraction objects yet. Search for a table and add it.</Empty>)}
      </Card>
    </div>
  );
}
