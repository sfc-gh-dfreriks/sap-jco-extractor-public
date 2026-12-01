import { Suspense, lazy, useMemo, useState, useEffect, useRef } from 'react';
import { Factory, Waves, Orbit, Play, Pause, Loader2, X, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { buildFlowModel, COLOR } from '@/lib/flow3d';
import { cn, fmt } from '@/lib/utils';
import { ErrorBox, Spinner } from '@/components/ui';
import type { PageProps } from '@/App';

// Three interactive 3D takes on the extraction pipeline: SAP S/4HANA tables read over RFC → RAW → BRONZE →
// SILVER → GOLD → Snowflake. Read-only (GET /api/pipeline); views are lazy-loaded so three.js only
// downloads when this page opens. The view components are shared with the mfg-use-cases app.
const FactoryView = lazy(() => import('@/components/flow3d/FactoryView'));
const SankeyView = lazy(() => import('@/components/flow3d/SankeyView'));
const ConstellationView = lazy(() => import('@/components/flow3d/ConstellationView'));

type View = 'factory' | 'sankey' | 'constellation';
const VIEWS: { id: View; label: string; icon: React.ElementType; blurb: string }[] = [
  { id: 'factory', label: 'Data Factory', icon: Factory,
    blurb: 'Each SAP table is a machine. Conveyors carry its rows, landed in RAW and typed in BRONZE, into the deduplicated silver tanks, on to the gold tables with SAP business names, and into Snowflake. More packets means more rows.' },
  { id: 'sankey', label: '3D Sankey', icon: Waves,
    blurb: 'Ribbon thickness is the rows kept at each step: silver holds one row per SAP key, gold the business-name tables and derived marts. RAW keeps every extracted version; click a table to see its RAW count.' },
  { id: 'constellation', label: 'Lineage Constellation', icon: Orbit,
    blurb: 'Every object as a chain: SAP table → RAW landing → BRONZE view → SILVER → GOLD, including derived gold marts. Click a node to fly to it.' },
];

export default function Pipeline3D(_props: PageProps) {
  const [view, setView] = useState<View>('factory');
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [lineageNode, setLineageNode] = useState<any>(null);
  const { data, error, loading, reload } = useAsync(() => api.get<any>('/pipeline'), []);
  const model = useMemo(() => (data ? buildFlowModel(data) : null), [data]);
  const sel = model?.nodes.find((n) => n.id === selected) ?? null;
  // The scene fills the window from its own top edge down (24px = main's bottom padding), never below 480px.
  const stage = useRef<HTMLDivElement>(null);
  const [stageH, setStageH] = useState(620);
  useEffect(() => {
    const fit = () => {
      const el = stage.current;
      if (el) setStageH(Math.max(480, Math.floor(window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - 24)));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [data, view]);
  const current = VIEWS.find((v) => v.id === view)!;
  const totals = useMemo(() => {
    if (!model) return null;
    const src = model.nodes.filter((n) => n.stage === 'source');
    return { tables: src.length, raw: src.reduce((a, n) => a + n.value, 0),
      silver: model.nodes.filter((n) => n.stage === 'object').reduce((a, n) => a + n.value, 0),
      gold: model.nodes.filter((n) => n.stage === 'mart').length };
  }, [model]);

  if (error) return <ErrorBox error={error} />;
  if (loading && !data) return <Spinner label="Reading the pipeline" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {VIEWS.map((v) => {
          const Icon = v.icon;
          return (
            <button key={v.id} onClick={() => { setView(v.id); setSelected(null); setLineageNode(null); }}
              className={cn('flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition',
                view === v.id ? 'border-sf-primary bg-sky-50 text-sf-dark' : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50')}>
              <Icon className="h-4 w-4" />{v.label}
            </button>
          );
        })}
        <div className="ml-auto flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm">
          <button onClick={() => reload()} className="flex items-center gap-1 text-gray-600" title="Re-read row counts"><RefreshCw className="h-4 w-4" />Refresh</button>
          <button onClick={() => setPlaying(!playing)} className="flex items-center gap-1 text-sf-deeper" aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}{playing ? 'Pause' : 'Play'}
          </button>
          <label className="flex items-center gap-2 text-xs text-gray-500">Speed
            <input type="range" min={0.25} max={3} step={0.25} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-24 accent-sky-500" />
          </label>
        </div>
      </div>
      <p className="text-sm text-gray-600">{current.blurb} Drag to orbit, scroll to zoom, hover to isolate a path.</p>

      <div ref={stage} style={{ height: stageH }} className="relative overflow-hidden rounded-xl border border-gray-200 bg-slate-50 shadow-sm">
        <Suspense fallback={<div className="flex h-full items-center justify-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />Loading 3D view…</div>}>
          {model && view === 'factory' && <FactoryView model={model} playing={playing} speed={speed} selected={selected} onSelect={setSelected} />}
          {model && view === 'sankey' && <SankeyView model={model} playing={playing} speed={speed} selected={selected} onSelect={setSelected} />}
          {model && view === 'constellation' && <ConstellationView lineage={model.lineage} playing={playing} speed={speed} onSelect={setLineageNode} />}
        </Suspense>

        {totals && (
          <div className={cn('pointer-events-none absolute bottom-3 left-3 rounded-lg px-3 py-2 text-xs shadow',
            view === 'factory' ? 'bg-white/90 text-slate-700' : 'bg-slate-900/70 text-slate-100')}>
            <div className="font-semibold">{data?.sapSystem} → {data?.database}</div>
            <div>{totals.tables} SAP tables · {fmt(totals.raw)} RAW rows → {fmt(totals.silver)} silver rows → {totals.gold} gold tables</div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
              {[['SAP table', COLOR.sap], ['Silver', COLOR.object], ['Gold', COLOR.mart]].map(([l, c]) => (
                <span key={l} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: c }} />{l}</span>
              ))}
            </div>
          </div>
        )}

        {(sel || lineageNode) && (
          <div className="absolute right-3 top-3 w-80 rounded-lg border border-gray-200 bg-white/95 p-3 text-xs shadow-lg">
            <div className="mb-1 flex items-start justify-between">
              <div>
                <div className="text-sm font-bold text-sf-deeper">{sel ? sel.label : lineageNode.name}</div>
                <div className="text-gray-500">{sel ? sel.sub : `${lineageNode.layer}${lineageNode.materialized ? ` · ${lineageNode.materialized}` : ''}`}</div>
              </div>
              <button onClick={() => { setSelected(null); setLineageNode(null); }} aria-label="Close"><X className="h-4 w-4 text-gray-400" /></button>
            </div>
            <table className="w-full">
              <tbody>
                {Object.entries(sel ? sel.detail : { Group: lineageNode.group, Description: lineageNode.description || '—' })
                  .filter(([, v]) => v !== '' && v !== undefined && v !== null)
                  .map(([k, v]) => (
                    <tr key={k} className="border-t align-top">
                      <td className="py-1 pr-2 text-gray-500">{k}</td>
                      <td className="break-all py-1 text-gray-800">{typeof v === 'number' ? fmt(v) : String(v)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
