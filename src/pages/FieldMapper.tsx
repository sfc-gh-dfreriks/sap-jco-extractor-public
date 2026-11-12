import { ChevronDown, ChevronRight, KeyRound, RefreshCw, Save, Wrench } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { PageProps } from '@/App';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api, ApiError, type ExtractionObject, type MappedField, type SchemaStatus } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn } from '@/lib/utils';
import { SchemaBadge } from './Catalog';

const DELTA_TYPES = new Set(['DATS', 'TIMS', 'NUMC', 'DEC', 'UTCL', 'DATN']);

function DomainValues({ domain }: { domain: string }) {
  const { data, error, loading } = useAsync(() => api.get<Array<Record<string, string>>>(`/sap/domains/${domain}/values`), [domain]);
  if (loading) return <Spinner label={`Reading ${domain} fixed values`} />;
  if (error) return <p className="text-xs text-red-700">{error}</p>;
  return (
    <div className="grid max-h-48 grid-cols-2 gap-x-6 overflow-y-auto text-xs md:grid-cols-3">
      {(data ?? []).map((v) => (
        <div key={v.VALPOS} className="flex gap-2 py-0.5">
          <span className="w-14 shrink-0 font-mono font-semibold">{v.DOMVALUE_L}{v.DOMVALUE_H ? `-${v.DOMVALUE_H}` : ''}</span>
          <span className="text-gray-600">{v.DDTEXT}</span>
        </div>
      ))}
    </div>
  );
}

export default function FieldMapper({ selected, navigate }: PageProps) {
  const table = selected;
  const fields = useAsync(() => (table ? api.get<MappedField[]>(`/meta/${table}/fields`) : Promise.resolve([])), [table]);
  const obj = useAsync(() => (table ? api.get<ExtractionObject | null>(`/objects/${table}`) : Promise.resolve(null)), [table]);
  const schema = useAsync(() => (table ? api.get<SchemaStatus>(`/objects/${table}/schema`).catch(() => null) : Promise.resolve(null)), [table]);

  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const [inc, setInc] = useState<string>('');
  const [where, setWhere] = useState('');
  const [ranges, setRanges] = useState('');
  const [readFunction, setReadFunction] = useState('RFC_READ_TABLE');
  const [maxRows, setMaxRows] = useState('');
  const [objectClass, setObjectClass] = useState<'MASTER' | 'TRANSACTION'>('MASTER');
  const [flags, setFlags] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [onlyChosen, setOnlyChosen] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Initialise from the saved object, or default to the dictionary keys.
  useEffect(() => {
    if (!fields.data) return;
    const dictKeys = fields.data.filter((f) => f.key).map((f) => f.FIELDNAME);
    const o = obj.data;
    setKeys(new Set(o?.keyFields?.length ? o.keyFields : dictKeys));
    setChosen(new Set(o ? [...o.fields, ...o.keyFields] : dictKeys));
    setInc(o?.incrementalField ?? '');
    setWhere(o?.where ?? '');
    setRanges((o?.ranges ?? []).join('\n'));
    setReadFunction(o?.readFunction ?? 'RFC_READ_TABLE');
    setMaxRows(o?.maxRowsPerCall == null ? '' : String(o.maxRowsPerCall));
    setObjectClass(o?.objectClass ?? 'MASTER');
    setFlags(new Set(o?.flagFields ?? []));
  }, [fields.data, obj.data]);

  const all = fields.data ?? [];
  const byName = useMemo(() => new Map(all.map((f) => [f.FIELDNAME, f])), [all]);
  const effective = useMemo(() => new Set([...chosen, ...keys, ...(inc ? [inc] : [])]), [chosen, keys, inc]);
  const width = [...effective].reduce((n, f) => n + (byName.get(f)?.width ?? 0), 0);
  const rowMax = readFunction === 'RFC_READ_TABLE' ? 512 : 30000;
  const keyWidth = [...keys].reduce((n, f) => n + (byName.get(f)?.width ?? 0), 0);
  const groupsNeeded = width > rowMax ? Math.ceil((width - keyWidth) / Math.max(1, rowMax - keyWidth)) : 1;
  const decodes = [...effective].filter((f) => byName.get(f)?.decodable).length;

  if (!table) return <Empty>Select an object in the Object Catalog first.</Empty>;
  if (fields.loading && !fields.data) return <Spinner label={`Loading ${table} field catalog`} />;

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, name: string) => {
    const next = new Set(set);
    next.has(name) ? next.delete(name) : next.add(name);
    setter(next);
  };

  const run = async (label: string, fn: () => Promise<unknown>, success: string) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
    } catch (e) {
      setError(String((e as Error).message) + (e instanceof ApiError && e.status === 409 ? '\nThe grain gate refused to deploy: choose key fields that are unique per row.' : ''));
    } finally {
      setBusy(null);
    }
  };

  const save = () => run('save', async () => {
    await api.put(`/objects/${table}`, {
      fields: [...chosen], keyFields: [...keys], incrementalField: inc || null, where: where.trim() || null,
      ranges: ranges.split('\n').map((r) => r.trim()).filter(Boolean),
      objectClass, flagFields: [...flags].filter((f) => effective.has(f)),
      readFunction, maxRowsPerCall: maxRows.trim() === '' ? null : Number(maxRows),
    });
    await obj.reload();
  }, `Saved ${table}.`);

  // Non-destructive: RAW keeps every batch, so Bronze/Silver/Gold are re-derived without losing data.
  const build = () => run('build', async () => {
    const r = await api.post<{ refreshModes: Record<string, string> }>(`/objects/${table}/build`);
    await schema.reload();
    return r;
  }, 'BRONZE view and SILVER/GOLD incremental dynamic tables deployed and registered in CAPTURE_CONTROL.');

  const resync = () => run('resync', async () => {
    await api.post(`/meta/${table}/sync`);
    await fields.reload();
  }, 'Dictionary metadata re-read from SAP.');

  const visible = all.filter((f) => {
    if (onlyChosen && !effective.has(f.FIELDNAME)) return false;
    const t = filter.trim().toUpperCase();
    return !t || f.FIELDNAME.includes(t) || f.description.toUpperCase().includes(t) || f.businessName.includes(t);
  });
  const deltaCandidates = all.filter((f) => DELTA_TYPES.has(f.DATATYPE));
  const saved = !!obj.data;

  return (
    <div className="space-y-6">
      <ErrorBox error={error ?? fields.error} />
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</div>}

      <div className="grid gap-4 md:grid-cols-5">
        <Stat label="Object" value={<span className="font-mono">{table}</span>} hint={obj.data?.description} />
        <Stat label="Fields selected" value={`${effective.size} / ${all.length}`} hint={`${keys.size} key field(s)`} />
        <Stat label="Row width" value={<span className={cn(width > rowMax && 'text-amber-600')}>{width} / {rowMax}</span>}
          hint={width > rowMax ? `read in ~${groupsNeeded} column groups joined on the key` : `${readFunction} row limit`} />
        <Stat label="Decoded fields" value={decodes} hint="domain fixed values" />
        <Stat label="Snowflake model" value={<SchemaBadge status={schema.data?.status} />} hint={saved ? 'saved object' : 'not saved yet'} />
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-gray-200">
        <div className={cn('h-full transition-all', width > rowMax ? 'bg-amber-500' : 'bg-sf-primary')}
          style={{ width: `${Math.min(100, (width / rowMax) * 100)}%` }} />
      </div>

      <Card title="Extraction settings" actions={<>
        <Button variant="secondary" onClick={resync} busy={busy === 'resync'}><RefreshCw className="h-3.5 w-3.5" />Re-read dictionary</Button>
        <Button onClick={save} busy={busy === 'save'}><Save className="h-3.5 w-3.5" />Save object</Button>
      </>}>
        <div className="grid gap-4 md:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">Incremental (delta) field</span>
            <select value={inc} onChange={(e) => setInc(e.target.value)} className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
              <option value="">None: always full load</option>
              {deltaCandidates.map((f) => <option key={f.FIELDNAME} value={f.FIELDNAME}>{f.FIELDNAME} - {f.FIELDTEXT}</option>)}
            </select>
            <span className="mt-1 block text-xs text-gray-500">Delta runs read field &gt;= last mark; Silver keeps the latest row per key. Deletes are only seen by unfiltered full runs.</span>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">WHERE clause (ABAP Open SQL)</span>
            <textarea value={where} onChange={(e) => setWhere(e.target.value)} rows={3} placeholder="AUART = 'TA' AND VKORG = '1710'"
              className="w-full rounded-lg border border-gray-300 px-2 py-1.5 font-mono text-xs" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">Ranges (one RFC call each)</span>
            <textarea value={ranges} onChange={(e) => setRanges(e.target.value)} rows={3}
              placeholder={"ERDAT < '20220101'\nERDAT >= '20220101'"} className="w-full rounded-lg border border-gray-300 px-2 py-1.5 font-mono text-xs" />
            <span className="mt-1 block text-xs text-gray-500">Optional fixed slices. Ranges must not overlap; repeated keys fail the run.</span>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">Read function</span>
            <select value={readFunction} onChange={(e) => setReadFunction(e.target.value)} className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
              <option value="RFC_READ_TABLE">RFC_READ_TABLE: 512 per row, wider rows in column groups</option>
              <option value="/BODS/RFC_READ_TABLE2">/BODS/RFC_READ_TABLE2: up to 30,000 per row, one call</option>
              <option value="/SAPDS/RFC_READ_TABLE2">/SAPDS/RFC_READ_TABLE2: same, Data Services copy</option>
            </select>
            <span className="mt-1 block text-xs text-gray-500">The /BODS/ functions ship with SAP Data Services and must be remote-enabled in the source system.</span>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">Max rows per call</span>
            <input value={maxRows} onChange={(e) => setMaxRows(e.target.value.replace(/[^0-9]/g, ''))} placeholder="default (bridge SAP_MAX_ROWS_PER_CALL)"
              className="w-full rounded-lg border border-gray-300 px-2 py-1.5 font-mono text-xs" />
            <span className="mt-1 block text-xs text-gray-500">Larger slices are split automatically on a key median (no paging). 0 = never split.</span>
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-sf-deeper">Object class</span>
            <select value={objectClass} onChange={(e) => setObjectClass(e.target.value as 'MASTER' | 'TRANSACTION')}
              className="w-full rounded-lg border border-gray-300 px-2 py-1.5 text-sm">
              <option value="MASTER">MASTER: target lag 24 hours</option>
              <option value="TRANSACTION">TRANSACTION: target lag 1 hour</option>
            </select>
            <span className="mt-1 block text-xs text-gray-500">The lag is a backstop; SP_CAPTURE_CYCLE refreshes Silver and Gold after every run.</span>
          </label>
          <div className="text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-sf-deeper">Deletion and block indicators (Silver FLAG_ columns)</span>
            <div className="flex flex-wrap gap-2">
              {[...effective].filter((f) => byName.get(f)?.sfType.startsWith('VARCHAR') && Number(byName.get(f)?.LENG) <= 2).sort().map((f) => (
                <label key={f} className={cn('flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-xs', flags.has(f) ? 'border-sf-primary bg-sf-light/40' : 'border-gray-200')}
                  title={byName.get(f)?.description}>
                  <input type="checkbox" checked={flags.has(f)} onChange={() => toggle(flags, setFlags, f)} />{f}
                </label>
              ))}
            </div>
            <span className="mt-1 block text-xs text-gray-500">Short CHAR indicators such as LOEVM, LVORM or ABGRU. Gold carries them as &lt;NAME&gt;_IS_SET; rows physically deleted in SAP are excluded from Gold.</span>
          </div>
        </div>
      </Card>

      <Card title={`Fields of ${table} (DDIF_FIELDINFO_GET: DD03L + DD04L/T + DD03T)`} actions={<>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter fields or descriptions"
          className="rounded-lg border border-gray-300 px-2 py-1 text-sm" />
        <label className="flex items-center gap-1 text-xs text-gray-600">
          <input type="checkbox" checked={onlyChosen} onChange={(e) => setOnlyChosen(e.target.checked)} />selected only
        </label>
      </>}>
        <div className="max-h-[560px] overflow-y-auto">
          {/* Fixed layout: an expanded fixed-value list must wrap, not widen the table. */}
          <table className="w-full table-fixed text-sm">
            <colgroup>
              <col className="w-8" /><col className="w-10" /><col className="w-28" /><col />
              <col className="w-24" /><col className="w-32" /><col className="w-60" /><col className="w-14" /><col className="w-36" />
            </colgroup>
            <thead className="sticky top-0 z-10 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500">
              <th className="py-2" /><th title="Key">Key</th><th>SAP field</th><th>Description</th>
              <th>DDIC type</th><th>Snowflake</th><th>Business name</th><th className="text-right">Width</th><th className="text-right">Fixed values</th>
            </tr></thead>
            <tbody>
              {visible.map((f) => {
                const isKey = keys.has(f.FIELDNAME);
                const on = effective.has(f.FIELDNAME);
                return [
                  <tr key={f.FIELDNAME} className={cn('border-b border-gray-50', on && 'bg-sky-50/50', !f.readable && 'opacity-50')}>
                    <td className="py-1.5">
                      <input type="checkbox" checked={on} disabled={!f.readable || isKey || inc === f.FIELDNAME}
                        onChange={() => toggle(chosen, setChosen, f.FIELDNAME)} />
                    </td>
                    <td>
                      <button onClick={() => toggle(keys, setKeys, f.FIELDNAME)} title="Toggle key field"
                        className={cn('rounded p-0.5', isKey ? 'text-amber-600' : 'text-gray-300 hover:text-gray-500')}>
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                    </td>
                    <td className="font-mono font-semibold text-sf-deeper">{f.FIELDNAME}</td>
                    <td className="text-gray-700">{f.FIELDTEXT || f.SCRTEXT_L}
                      {f.REFFIELD && <span className="ml-1 text-xs text-gray-400">({f.REFTABLE}.{f.REFFIELD})</span>}</td>
                    <td className="font-mono text-xs">{f.DATATYPE}({Number(f.LENG)}{Number(f.DECIMALS) ? `,${Number(f.DECIMALS)}` : ''})</td>
                    <td className="font-mono text-xs text-gray-600">{f.readable ? f.sfType : <Badge tone="red">not readable</Badge>}</td>
                    <td className="truncate font-mono text-xs" title={f.businessName}>{f.businessName}</td>
                    <td className="text-right text-xs">{f.width}</td>
                    <td className="text-right">
                      {f.decodable && (
                        <button onClick={() => setOpen(open === f.FIELDNAME ? null : f.FIELDNAME)} title={f.DOMNAME} className="inline-flex max-w-full items-center gap-0.5 truncate text-xs text-sf-dark hover:underline">
                          {open === f.FIELDNAME ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}{f.DOMNAME}
                        </button>
                      )}
                    </td>
                  </tr>,
                  open === f.FIELDNAME && f.DOMNAME ? (
                    <tr key={`${f.FIELDNAME}-dv`} className="bg-gray-50"><td colSpan={9} className="px-10 py-3 whitespace-normal break-words"><DomainValues domain={f.DOMNAME} /></td></tr>
                  ) : null,
                ];
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {schema.data?.status === 'differs' && (
          <span className="mr-auto text-sm text-amber-800">
            The deployed model has other columns (missing {schema.data.missing.length}, extra {schema.data.extra.length}). Build again to re-derive
            the layers from RAW; no data is lost, and new columns fill in from the next full run.
          </span>
        )}
        <Button variant="secondary" onClick={build} busy={busy === 'build'} disabled={!saved}><Wrench className="h-3.5 w-3.5" />Build model</Button>
        <Button onClick={() => navigate('jobs')} disabled={!saved}>Go to jobs</Button>
      </div>
    </div>
  );
}
