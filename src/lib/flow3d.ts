// Shared model for the 3D pipeline views (Data Factory, 3D Sankey, Lineage Constellation), built from
// GET /api/pipeline: each extraction object flows SAP table (RFC from S/4HANA) → RAW landing → BRONZE typed
// view → SILVER dynamic table (deduplicated, delete-aware) → GOLD dynamic table(s) with business names → Snowflake.
// Same shape as the mfg-use-cases app, so the view components are shared unchanged.
export type Stage = 'source' | 'object' | 'mart' | 'snowflake';

export interface FlowNode {
  id: string;
  stage: Stage;
  label: string;
  sub?: string;
  family?: 'SAP' | 'Non-SAP';
  value: number;
  spend?: number;
  active: boolean;
  detail: Record<string, string | number>;
}
export interface FlowLink { source: string; target: string; value: number; active: boolean }
export interface FlowModel { nodes: FlowNode[]; links: FlowLink[]; lineage: { nodes: any[]; edges: any[] } }

export function buildFlowModel(p: any): FlowModel {
  const nodes: FlowNode[] = [];
  const links: FlowLink[] = [];
  const ln: any[] = []; const le: any[] = [];
  const sys = p?.sapSystem ?? 'S4H';
  for (const o of p?.objects ?? []) {
    const t = o.table as string;
    const rawRows = o.raw?.rows ?? 0, silverRows = o.silver?.rows ?? 0;
    const load = o.lastLoad;
    nodes.push({
      id: `src:${t}`, stage: 'source', label: t, sub: o.description, family: 'SAP', value: rawRows, active: !!o.raw,
      detail: {
        'SAP table': `${t} (${o.objectClass?.toLowerCase() || 'object'})`, Description: o.description,
        'Read with': o.readFunction || 'RFC_READ_TABLE', Fields: o.fields, 'RAW rows landed': rawRows,
        ...(load ? { 'Last load': `${load.mode} · ${load.status}`, 'Rows extracted': load.rowsExtracted, 'Inserted / updated': `${load.inserted} / ${load.updated}`, 'Loaded at': load.at } : {}),
        ...(o.where ? { Filter: o.where } : {}),
      },
    });
    if (o.silver) {
      nodes.push({ id: `obj:${t}`, stage: 'object', label: `DT_${t}`, sub: o.silver.name, value: silverRows, active: true,
        detail: { Table: `${p.database}.${o.silver.name}`, Rows: silverRows, Role: 'One row per SAP key, latest version, IS_DELETED_IN_SAP', Bronze: o.bronze?.name ?? '' } });
      // sized by rows kept in silver (one per SAP key); RAW keeps every extracted version and is shown in the detail card
      links.push({ source: `src:${t}`, target: `obj:${t}`, value: Math.max(1, silverRows), active: true });
    }
    for (const g of o.gold ?? []) {
      const short = g.name.replace(/^GOLD\./, '');
      nodes.push({ id: `mart:${short}`, stage: 'mart', label: short, sub: g.derived ? `derived from ${t}` : 'business names + decoded values',
        value: g.rows, active: true, detail: { Table: `${p.database}.${g.name}`, Rows: g.rows, Kind: g.derived ? 'Derived gold mart' : 'Gold: SAP business names, decoded domain values', ...(g.comment ? { Comment: g.comment } : {}) } });
      if (o.silver) links.push({ source: `obj:${t}`, target: `mart:${short}`, value: Math.max(1, g.rows), active: true });
    }
    // lineage graph: SAP table → RAW → BRONZE → SILVER → GOLD
    const id = (k: string) => `${k}:${t}`;
    ln.push({ id: id('sap'), name: `${sys}.${t}`, layer: 'source', group: 'sap_s4h', description: o.description, active: true });
    if (o.raw) { ln.push({ id: id('raw'), name: o.raw.name, layer: 'staging', group: 'raw', description: 'Append-only landing', active: true, materialized: 'table' }); le.push({ source: id('sap'), target: id('raw') }); }
    if (o.bronze) { ln.push({ id: id('bronze'), name: o.bronze.name, layer: 'staging', group: 'bronze', description: 'Typed view over RAW', active: true, materialized: 'view' }); le.push({ source: id(o.raw ? 'raw' : 'sap'), target: id('bronze') }); }
    if (o.silver) { ln.push({ id: id('silver'), name: o.silver.name, layer: 'silver', group: 'silver', description: 'Deduplicated, delete-aware', active: true, materialized: 'dynamic_table' }); le.push({ source: id(o.bronze ? 'bronze' : 'raw'), target: id('silver') }); }
    for (const g of o.gold ?? []) { const gid = `gold:${g.name}`; ln.push({ id: gid, name: g.name, layer: 'gold', group: 'gold', description: g.comment || (g.derived ? 'Derived mart' : 'Business names'), active: true, materialized: 'dynamic_table' }); le.push({ source: id('silver'), target: gid }); }
  }
  const total = nodes.filter((n) => n.stage === 'source').reduce((a, n) => a + n.value, 0);
  const golds = nodes.filter((n) => n.stage === 'mart');
  nodes.push({ id: 'snowflake', stage: 'snowflake', label: 'Snowflake', sub: p?.database, value: total, active: true,
    detail: { Database: p?.database ?? '', 'Gold tables': golds.length, 'RAW rows landed': total, Serves: 'Data Preview, Snowsight, Cortex' } });
  for (const g of golds) links.push({ source: g.id, target: 'snowflake', value: Math.max(1, g.value), active: true });
  return { nodes, links, lineage: { nodes: ln, edges: le } };
}

export const STAGE_X: Record<Stage, number> = { source: -9, object: -2.5, mart: 4, snowflake: 10 };
export const STAGE_LABEL: Record<Stage, string> = { source: 'SAP S/4HANA tables (RFC)', object: 'Silver (deduplicated)', mart: 'Gold (business names)', snowflake: 'Served on Snowflake' };

export const COLOR = {
  sap: '#29b5e8', nonSap: '#8b5cf6', object: '#10b981', mart: '#f59e0b', snowflake: '#29b5e8', inactive: '#94a3b8',
};
export const nodeColor = (n: FlowNode) => !n.active ? COLOR.inactive
  : n.stage === 'source' ? (n.family === 'SAP' ? COLOR.sap : COLOR.nonSap)
  : n.stage === 'object' ? COLOR.object : n.stage === 'mart' ? COLOR.mart : COLOR.snowflake;

export function layout(model: FlowModel, gap = 1.6) {
  const pos = new Map<string, [number, number, number]>();
  for (const stage of ['source', 'object', 'mart', 'snowflake'] as Stage[]) {
    const ns = model.nodes.filter((n) => n.stage === stage);
    ns.forEach((n, i) => pos.set(n.id, [STAGE_X[stage], ((ns.length - 1) / 2 - i) * gap, 0]));
  }
  return pos;
}
