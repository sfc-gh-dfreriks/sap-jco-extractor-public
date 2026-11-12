import { ChevronDown, ChevronRight, KeyRound, RefreshCw, Save, Wrench } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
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

// ---------------------------------------------------------------- column sizing for the fields table
// Columns size to their longest value (measured with the cell's font, capped so one long name cannot crowd out the
// rest); a drag handle on each header resizes it by hand and the width is remembered. Double-click resets to auto.
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
const SANS = 'Inter, ui-sans-serif, system-ui, sans-serif';
type ColId = 'pick' | 'key' | 'field' | 'desc' | 'ddic' | 'sf' | 'business' | 'width' | 'fixed';
/** pct: the share of values the auto width fits in full (1 = the longest); the rest truncate with a hover title. */
interface ColSpec { id: ColId; label: string; font: string; min: number; max: number; fixed?: boolean; pct?: number; text?: (f: MappedField) => string }
const PAD = 18; // horizontal cell padding (px-2 each side) plus a little air
const COLS: ColSpec[] = [
  { id: 'pick', label: '', font: '', min: 32, max: 32, fixed: true },
  { id: 'key', label: 'Key', font: '', min: 44, max: 44, fixed: true },
  { id: 'field', label: 'SAP field', font: `600 14px ${MONO}`, min: 90, max: 280, pct: 1, text: (f) => f.FIELDNAME },
  { id: 'desc', label: 'Description', font: `14px ${SANS}`, min: 240, max: 560 },
  { id: 'ddic', label: 'DDIC type', font: `12px ${MONO}`, min: 84, max: 160,
    text: (f) => `${f.DATATYPE}(${Number(f.LENG)}${Number(f.DECIMALS) ? `,${Number(f.DECIMALS)}` : ''})` },
  { id: 'sf', label: 'Snowflake', font: `12px ${MONO}`, min: 96, max: 200, text: (f) => (f.readable ? String(f.sfType ?? '') : 'not readable') },
  { id: 'business', label: 'Business name', font: `12px ${MONO}`, min: 120, max: 360, text: (f) => String(f.businessName ?? '') },
  { id: 'width', label: 'Width', font: `12px ${SANS}`, min: 56, max: 90, text: (f) => String(f.width ?? '') },
  { id: 'fixed', label: 'Fixed values', font: `12px ${SANS}`, min: 96, max: 220, text: (f) => (f.decodable ? `▸ ${f.DOMNAME}` : '') },
];
const HEADER_FONT = `600 12px ${SANS}`;
const STORE = 'jco.fieldMapper.columnWidths';

let canvas: HTMLCanvasElement | null = null;
function measure(text: string, font: string): number {
  canvas ??= document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  return ctx.measureText(text).width;
}

function useColumnWidths(rows: MappedField[]) {
  const [manual, setManual] = useState<Partial<Record<ColId, number>>>(() => {
    try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem(STORE, JSON.stringify(manual)); }, [manual]);
  const auto = useMemo(() => {
    const out = {} as Record<ColId, number>;
    for (const c of COLS) {
      if (c.fixed) { out[c.id] = c.min; continue; }
      // Header labels render upper case with letter spacing. Values size to the 95th percentile by default so a handful of
      // very long names (truncated, full text on hover) do not widen the column for everyone; SAP field fits them all.
      let w = measure(c.label.toUpperCase(), HEADER_FONT) + c.label.length * 0.6;
      if (c.text && rows.length) {
        const lens = rows.map((r) => measure(c.text!(r), c.font)).sort((a, b) => a - b);
        w = Math.max(w, lens[Math.min(lens.length - 1, Math.floor(lens.length * (c.pct ?? 0.95)))]);
      }
      out[c.id] = Math.round(Math.min(c.max, Math.max(c.min, w + PAD)));
    }
    return out;
  }, [rows]);
  const width = (id: ColId) => manual[id] ?? auto[id];
  const drag = useRef<{ id: ColId; x: number; w: number } | null>(null);
  const onMove = useCallback((e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const c = COLS.find((x) => x.id === d.id)!;
    setManual((m) => ({ ...m, [d.id]: Math.round(Math.max(Math.min(c.min, 60), d.w + e.clientX - d.x)) }));
  }, []);
  const onUp = useCallback(() => {
    drag.current = null;
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  }, [onMove]);
  const startResize = (id: ColId, e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement!;
    drag.current = { id, x: e.clientX, w: th.getBoundingClientRect().width };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const reset = (id?: ColId) => setManual((m) => { if (!id) return {}; const n = { ...m }; delete n[id]; return n; });
  // Description takes the remaining space unless it was resized by hand; the table never gets narrower than its columns.
  const descFlexible = manual.desc == null;
  const minWidth = COLS.reduce((n, c) => n + (c.id === 'desc' && descFlexible ? c.min : width(c.id)), 0);
  return { width, startResize, reset, descFlexible, minWidth, resized: Object.keys(manual).length > 0 };
}

function ResizeHandle({ onPointerDown, onReset }: { onPointerDown: (e: ReactPointerEvent) => void; onReset: () => void }) {
  return (
    <span role="separator" aria-orientation="vertical" title="Drag to resize · double-click to fit"
      onPointerDown={onPointerDown} onDoubleClick={onReset} onClick={(e) => e.stopPropagation()}
      className="group absolute right-0 top-0 z-20 flex h-full w-2.5 cursor-col-resize select-none justify-center">
      <span className="my-1.5 w-px bg-gray-200 group-hover:w-0.5 group-hover:bg-sky-500" />
    </span>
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
  const cols = useColumnWidths(all);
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
        {cols.resized && <button onClick={() => cols.reset()} className="text-xs text-sf-dark hover:underline" title="Fit every column to its content again">Reset columns</button>}
      </>}>
        <div className="max-h-[560px] overflow-auto">
          {/* Fixed layout with measured widths: an expanded fixed-value list wraps instead of widening the table. */}
          <table className="w-full table-fixed text-sm [&_td]:px-2 [&_th]:px-2" style={{ minWidth: cols.minWidth }}>
            <colgroup>
              {COLS.map((c) => <col key={c.id} style={c.id === 'desc' && cols.descFlexible ? undefined : { width: cols.width(c.id) }} />)}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500">
              {COLS.map((c) => (
                <th key={c.id} title={c.id === 'key' ? 'Key' : undefined}
                  className={cn('relative whitespace-nowrap py-2', (c.id === 'width' || c.id === 'fixed') && 'text-right')}>
                  <span className="block truncate">{c.label}</span>
                  {!c.fixed && <ResizeHandle onPointerDown={(e) => cols.startResize(c.id, e)} onReset={() => cols.reset(c.id)} />}
                </th>
              ))}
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
                    <td className="truncate font-mono font-semibold text-sf-deeper" title={f.FIELDNAME}>{f.FIELDNAME}</td>
                    <td className="break-words text-gray-700">{f.FIELDTEXT || f.SCRTEXT_L}
                      {f.REFFIELD && <span className="ml-1 text-xs text-gray-400">({f.REFTABLE}.{f.REFFIELD})</span>}</td>
                    <td className="truncate font-mono text-xs">{f.DATATYPE}({Number(f.LENG)}{Number(f.DECIMALS) ? `,${Number(f.DECIMALS)}` : ''})</td>
                    <td className="truncate font-mono text-xs text-gray-600">{f.readable ? f.sfType : <Badge tone="red">not readable</Badge>}</td>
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
