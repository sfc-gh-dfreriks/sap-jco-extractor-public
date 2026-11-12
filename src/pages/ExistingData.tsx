import { Download, Link2, MessageSquareText, RefreshCw, Save, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api, STATIC } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn } from '@/lib/utils';

type Source = { database: string; schema: string; table: string };
type Match = { column: string; columnType: string; field: string | null; method: string | null; confidence: number; ambiguous: boolean; candidates: string[]; warning?: string };
type Field = { FIELDNAME: string; DATATYPE: string; LENG: string; key: boolean; businessName: string; description: string; decodable: boolean };
type MatchResponse = {
  source: Source & { fqn: string }; sapObject: string; sapObjectText: string; columns: Array<{ name: string; type: string }>;
  fields: Field[]; auto: { matches: Match[]; unmatchedColumns: string[]; unmatchedFields: string[] };
  saved: Array<{ column: string; field: string }> | null; savedColumns: string[]; stale: boolean;
};
type External = { source_fqn: string; source_database: string; source_schema: string; source_table: string; sap_object: string;
  mapped_columns: number; total_columns: number; view_name: string | null; view_built_at: string | null; comment_result: string | null; status: string };

const METHOD_TONE: Record<string, 'green' | 'blue' | 'amber' | 'gray'> = { exact: 'green', normalized: 'blue', affix: 'amber', business: 'amber', manual: 'gray' };
const qs = (s: Source) => `database=${encodeURIComponent(s.database)}&schema=${encodeURIComponent(s.schema)}&table=${encodeURIComponent(s.table)}`;

function Picker({ onPick }: { onPick: (s: Source, suggested: string) => void }) {
  const [db, setDb] = useState('');
  const [schema, setSchema] = useState('');
  const dbs = useAsync(() => api.get<Array<{ name: string }>>('/sf/databases'));
  const schemas = useAsync(() => (db ? api.get<string[]>(`/sf/schemas?database=${encodeURIComponent(db)}`) : Promise.resolve([])), [db]);
  const tables = useAsync(() => (db && schema ? api.get<Array<{ name: string; kind: string; rows: number | null; suggestedSapObject: string }>>(
    `/sf/tables?database=${encodeURIComponent(db)}&schema=${encodeURIComponent(schema)}`) : Promise.resolve([])), [db, schema]);
  const sel = 'w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm';
  return (
    <Card title="1. Choose a Snowflake table loaded by another tool">
      <ErrorBox error={dbs.error ?? schemas.error ?? tables.error} />
      <div className="grid gap-4 md:grid-cols-3">
        <label className="text-sm"><span className="mb-1 block font-medium text-sf-deeper">Database</span>
          <select className={sel} value={db} onChange={(e) => { setDb(e.target.value); setSchema(''); }}>
            <option value="">Select...</option>{(dbs.data ?? []).map((d) => <option key={d.name}>{d.name}</option>)}
          </select></label>
        <label className="text-sm"><span className="mb-1 block font-medium text-sf-deeper">Schema</span>
          <select className={sel} value={schema} onChange={(e) => setSchema(e.target.value)} disabled={!db}>
            <option value="">Select...</option>{(schemas.data ?? []).map((s) => <option key={s}>{s}</option>)}
          </select></label>
        <div className="text-sm"><span className="mb-1 block font-medium text-sf-deeper">Table or view</span>
          {tables.loading && schema ? <Spinner /> : (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-gray-200">
              {(tables.data ?? []).map((t) => (
                <button key={t.name} onClick={() => onPick({ database: db, schema, table: t.name }, t.suggestedSapObject)}
                  className="flex w-full items-center justify-between px-2 py-1 text-left text-xs hover:bg-sky-50">
                  <span className="font-mono">{t.name}</span>
                  <span className="text-gray-400">{t.kind}{t.rows != null ? ` · ${t.rows.toLocaleString()} rows` : ''}</span>
                </button>
              ))}
              {schema && !tables.data?.length && <p className="p-2 text-xs text-gray-400">No tables</p>}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function ExistingData() {
  const list = useAsync(() => api.get<External[]>('/external'));
  const [source, setSource] = useState<Source | null>(null);
  const [sapObject, setSapObject] = useState('');
  const [m, setM] = useState<MatchResponse | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sqlText, setSqlText] = useState<{ view: string; comments: string } | null>(null);
  const [tab, setTab] = useState<'view' | 'comments'>('view');

  const run = async (label: string, fn: () => Promise<string | void>) => {
    setBusy(label); setError(null); setNotice(null);
    try { const msg = await fn(); if (msg) setNotice(msg); } catch (e) { setError(String((e as Error).message)); } finally { setBusy(null); }
  };

  const doMatch = (s: Source, obj: string, resync = false) => run('match', async () => {
    const r = await api.post<MatchResponse>('/external/match', { source: s, sapObject: obj || undefined, resync });
    setM(r); setSapObject(r.sapObject); setSqlText(null);
    // Saved choices win; auto-matches fill only columns the saved mapping never covered (new since).
    const covered = new Set(r.savedColumns);
    const auto = r.auto.matches.filter((x) => x.field && !covered.has(x.column)).map((x) => ({ column: x.column, field: x.field! }));
    const taken = new Set((r.saved ?? []).map((x) => x.field));
    setMapping(Object.fromEntries([...(r.saved ?? []), ...auto.filter((x) => !taken.has(x.field))].map((x) => [x.column, x.field])));
  });

  const pick = (s: Source, suggested: string) => { setSource(s); setSapObject(suggested); doMatch(s, suggested); };

  const byCol = useMemo(() => new Map((m?.auto.matches ?? []).map((x) => [x.column, x])), [m]);
  const fieldBy = useMemo(() => new Map((m?.fields ?? []).map((f) => [f.FIELDNAME, f])), [m]);
  const used = useMemo(() => Object.values(mapping).filter(Boolean), [mapping]);
  const dupes = new Set(used.filter((f, i) => used.indexOf(f) !== i));
  const mapped = used.length;
  const decodes = used.filter((f) => fieldBy.get(f)?.decodable).length;

  const save = () => run('save', async () => {
    const r = await api.put<{ mapped: number; total: number }>('/external/mapping', {
      source, sapObject, mapping: Object.entries(mapping).filter(([, f]) => f).map(([column, field]) => ({ column, field })) });
    await list.reload();
    setSqlText(await api.get(`/external/sql?${qs(source!)}`));
    return `Mapping saved: ${r.mapped} of ${r.total} columns mapped to ${sapObject}.`;
  });
  const buildView = () => run('view', async () => {
    const r = await api.post<{ view: string; rows: number }>('/external/view', { source });
    await list.reload();
    return `Created ${r.view} (${r.rows.toLocaleString()} rows). The source table was not changed.`;
  });
  const comment = () => {
    if (!window.confirm(`Write SAP descriptions as comments on ${m?.source.fqn}?\n\nThis alters the source table's metadata (not its data). ` +
      'The tool that loads it may overwrite comments when it recreates the table; use this again to re-apply.')) return;
    run('comments', async () => {
      const r = await api.post<{ applied: number; failed: number; results: Array<{ ok: boolean; error?: string }> }>('/external/comments', { source, confirm: true });
      await list.reload();
      const errs = r.results.filter((x) => !x.ok).map((x) => x.error).slice(0, 3).join('\n');
      if (r.failed) throw new Error(`${r.applied} comments applied, ${r.failed} failed:\n${errs}`);
      return `${r.applied} comments applied to ${m?.source.fqn}.`;
    });
  };

  useEffect(() => { if (m && source && m.saved) api.get<{ view: string; comments: string }>(`/external/sql?${qs(source)}`).then(setSqlText).catch(() => setSqlText(null)); }, [m]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? list.error} />
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</div>}

      <Card title="Enriched tables" actions={<Button variant="secondary" onClick={() => list.reload()}><RefreshCw className="h-3.5 w-3.5" />Check drift</Button>}>
        {list.loading && !list.data ? <Spinner /> : list.data?.length ? (
          <table className="w-full text-sm">
            <thead><tr className="border-b text-left text-xs uppercase text-gray-500">
              <th className="py-2">Source table</th><th>SAP object</th><th className="pr-6 text-right">Mapped</th><th>Enriched view</th><th>Source comments</th><th>Status</th><th />
            </tr></thead>
            <tbody>{list.data.map((o) => (
              <tr key={o.source_fqn} className="border-b border-gray-50">
                <td className="py-1.5 font-mono text-xs">{o.source_fqn}</td>
                <td className="font-mono text-xs font-semibold">{o.sap_object}</td>
                <td className="pr-6 text-right text-xs">{o.mapped_columns} / {o.total_columns}</td>
                <td className="font-mono text-xs">{o.view_name ? o.view_name.split('.').slice(1).join('.') : '-'}</td>
                <td className="text-xs">{o.comment_result ?? '-'}</td>
                <td><Badge tone={o.status === 'current' ? 'green' : o.status === 'stale' ? 'amber' : 'red'}>{o.status === 'stale' ? 'columns changed' : o.status}</Badge></td>
                <td className="text-right"><Button variant="secondary" onClick={() => pick({ database: o.source_database, schema: o.source_schema, table: o.source_table }, o.sap_object)}>Open</Button></td>
              </tr>
            ))}</tbody>
          </table>
        ) : <Empty>No tables enriched yet. Pick one below.</Empty>}
      </Card>

      <Picker onPick={pick} />

      {source && (
        <Card title={`2. Map ${source.database}.${source.schema}.${source.table} to SAP metadata`} actions={<>
          <input value={sapObject} onChange={(e) => setSapObject(e.target.value.toUpperCase())} placeholder="SAP table or CDS view"
            className="w-48 rounded-lg border border-gray-300 px-2 py-1 font-mono text-sm" />
          <Button variant="secondary" onClick={() => doMatch(source, sapObject)} busy={busy === 'match'}><Wand2 className="h-3.5 w-3.5" />Auto-match</Button>
          <Button variant="secondary" onClick={() => doMatch(source, sapObject, true)} title="Re-read the ABAP Dictionary over RFC">Re-read dictionary</Button>
        </>}>
          {busy === 'match' && !m ? <Spinner label="Reading the source columns and the ABAP Dictionary" /> : m && (
            <div className="space-y-4">
              {m.stale && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                The source table's columns changed since this mapping was saved (the loading tool added, removed or retyped columns). Review new matches below and save again.</div>}
              <div className="grid gap-4 md:grid-cols-4">
                <Stat label="SAP object" value={<span className="font-mono">{m.sapObject}</span>} hint={m.sapObjectText} />
                <Stat label="Columns mapped" value={`${mapped} / ${m.columns.length}`} hint={`${m.auto.unmatchedColumns.length} not matched automatically`} />
                <Stat label="Decoded fields" value={decodes} hint="domain fixed values (DD07T)" />
                <Stat label="Mapping" value={m.saved ? 'saved' : 'auto, not saved'} hint={m.saved ? 'loaded from SAP_META' : 'review, then save'} />
              </div>
              <div className="max-h-[480px] overflow-y-auto">
                <table className="w-full table-fixed text-sm">
                  <colgroup><col className="w-48" /><col className="w-36" /><col className="w-64" /><col className="w-28" /><col /></colgroup>
                  <thead className="sticky top-0 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500">
                    <th className="py-2">Snowflake column</th><th>Type</th><th>SAP field</th><th>Match</th><th>SAP description / notes</th>
                  </tr></thead>
                  <tbody>{m.columns.map((c) => {
                    const a = byCol.get(c.name);
                    const f = mapping[c.name] ?? '';
                    const def = fieldBy.get(f);
                    const method = !f ? null : a?.field === f ? a.method : 'manual';
                    return (
                      <tr key={c.name} className={cn('border-b border-gray-50', dupes.has(f) && 'bg-red-50')}>
                        <td className="truncate py-1 font-mono text-xs" title={c.name}>{c.name}</td>
                        <td className="truncate font-mono text-xs text-gray-500">{c.type}</td>
                        <td>
                          <select value={f} onChange={(e) => setMapping({ ...mapping, [c.name]: e.target.value })}
                            className="w-full rounded border border-gray-300 px-1 py-0.5 font-mono text-xs">
                            <option value="">(not mapped)</option>
                            {m.fields.map((x) => <option key={x.FIELDNAME} value={x.FIELDNAME}>{x.FIELDNAME} - {x.businessName}</option>)}
                          </select>
                        </td>
                        <td>{method && <Badge tone={METHOD_TONE[method] ?? 'gray'}>{method}</Badge>}
                          {a?.ambiguous && !f && <Badge tone="amber">ambiguous</Badge>}</td>
                        <td className="truncate text-xs" title={def?.description}>
                          {def ? <span>{def.description.split(' [')[0]} <span className="text-gray-400">{def.DATATYPE}({Number(def.LENG)})</span></span>
                            : a?.ambiguous ? <span className="text-amber-700">candidates: {a.candidates.join(', ')}</span> : <span className="text-gray-400">passed through unchanged</span>}
                          {a?.warning && a.field === f && <span className="ml-2 text-amber-700">{a.warning}</span>}
                          {dupes.has(f) && <span className="ml-2 text-red-700">mapped twice</span>}
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto text-xs text-gray-500">Source data is never copied. The enriched view lives in {'<DB>'}.ENRICHED; comments change only the source table's descriptions.</span>
                <Button onClick={save} busy={busy === 'save'} disabled={dupes.size > 0}><Save className="h-3.5 w-3.5" />Save mapping</Button>
                <Button variant="secondary" onClick={buildView} busy={busy === 'view'} disabled={!m.saved && !sqlText}><Link2 className="h-3.5 w-3.5" />Build enriched view</Button>
                <Button variant="secondary" onClick={comment} busy={busy === 'comments'} disabled={!m.saved && !sqlText}><MessageSquareText className="h-3.5 w-3.5" />Comment source table</Button>
                {!STATIC && <a href={`/api/external/mapping.csv?${qs(source)}`} className={cn('inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-sf-deeper hover:bg-gray-50', !m.saved && !sqlText && 'pointer-events-none opacity-50')}>
                  <Download className="h-3.5 w-3.5" />Mapping CSV</a>}
              </div>
            </div>
          )}
        </Card>
      )}

      {sqlText && (
        <Card title="3. Generated SQL" actions={<>
          {(['view', 'comments'] as const).map((k) => <Button key={k} variant={tab === k ? 'primary' : 'secondary'} onClick={() => setTab(k)}>{k === 'view' ? 'Enriched view' : 'Source comments'}</Button>)}
        </>}>
          <pre className="max-h-96 overflow-auto rounded-lg bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">{sqlText[tab]}</pre>
        </Card>
      )}
    </div>
  );
}
