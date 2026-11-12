import { RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Empty, ErrorBox, Spinner, Stat } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';
import { cn, fmt } from '@/lib/utils';

type Row = Record<string, any>;
type Summary = { synced: boolean; lastSync?: Row[]; roles?: Row; users?: Row; classes?: Row[]; top?: Row[] };
type SyncStatus = { state: 'idle' | 'running' | 'succeeded' | 'failed'; step: string; startedAt?: string; finishedAt?: string; error?: string };
type Restriction = { authObject: string; authText: string; field: string; tableField: string; goldColumn: string | null;
  inSelectedFields: boolean; roles: number; allValueRoles: number; values: string[] };
type Access = { table: string; gold: string; authGroup: string | null; roles: number; roles_in_use: number; users: number; restrictions: Restriction[] };

const CLASS_TONE: Record<string, 'green' | 'blue' | 'gray' | 'amber' | 'red'> = { table: 'green', row: 'blue', function: 'gray', hr: 'amber', other: 'gray' };
const CLASS_TEXT: Record<string, string> = {
  table: 'Table access: maps to SELECT grants', row: 'Row restriction: maps to row access policies',
  function: 'Transactions, RFC, services: no Snowflake equivalent', hr: 'HR authorizations: needs a dedicated model', other: 'Application-specific: review case by case',
};
const TABS = ['Overview', 'Roles', 'Data access', 'Mapping concept'] as const;

function SyncBar({ onDone }: { onDone: () => void }) {
  const [s, setS] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api.get<SyncStatus>('/security/sync').then(setS).catch(() => undefined); }, []);
  useEffect(() => {
    if (s?.state !== 'running') return;
    const t = setInterval(async () => {
      const n = await api.get<SyncStatus>('/security/sync').catch(() => null);
      if (!n) return;
      setS(n);
      if (n.state !== 'running') onDone();
    }, 2000);
    return () => clearInterval(t);
  }, [s?.state]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setError(null);
    try { setS(await api.post<SyncStatus>('/security/sync')); } catch (e) { setError(String((e as Error).message)); }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
      <ShieldCheck className="h-5 w-5 text-sf-primary" />
      <div className="text-sm text-gray-700">
        Reads SAP role tables over RFC (read-only, allow-listed: AGR_*, TDDAT, TBRG, TOBJ/T). <b>USR02 and password data are never read.</b>{' '}
        Nothing is granted in Snowflake.
      </div>
      <div className="ml-auto flex items-center gap-2">
        {s?.state === 'running' && <span className="text-xs text-gray-500">{s.step}…</span>}
        {s?.state === 'failed' && <span className="text-xs text-red-700">{s.error}</span>}
        {s?.state === 'succeeded' && s.finishedAt && <span className="text-xs text-gray-500">last sync {new Date(s.finishedAt).toLocaleString()}</span>}
        <Button onClick={start} busy={s?.state === 'running'}><RefreshCw className="h-3.5 w-3.5" />Sync SAP security</Button>
      </div>
      <ErrorBox error={error} />
    </div>
  );
}

function Overview({ d }: { d: Summary }) {
  const r = d.roles ?? {}, u = d.users ?? {};
  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-5">
        <Stat label="Roles" value={fmt(r.roles)} hint={`${fmt(r.sap_delivered)} SAP-delivered · ${fmt(r.custom)} custom`} />
        <Stat label="Composite roles" value={fmt(r.composite)} hint={`${fmt(r.derived)} derived roles`} />
        <Stat label="Users with roles" value={fmt(u.users)} hint={`${fmt(u.valid_today)} of ${fmt(u.assignments)} assignments valid today`} />
        <Stat label="Roles in use" value={fmt(u.roles_in_use)} hint="assigned to at least one user today" />
        <Stat label="Authorization objects" value={fmt((d.classes ?? []).reduce((n, c) => n + Number(c.objects), 0))} hint="used by roles in this client" />
      </div>
      <Card title="What the authorizations protect">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Class</th><th>Meaning for Snowflake</th>
            <th className="text-right">Objects</th><th className="text-right">Authorization values</th><th className="w-1/3" /></tr></thead>
          <tbody>{(d.classes ?? []).map((c) => {
            const total = (d.classes ?? []).reduce((n, x) => n + Number(x.value_rows), 0) || 1;
            return (
              <tr key={c.object_class} className="border-b border-gray-50">
                <td className="py-1.5"><Badge tone={CLASS_TONE[c.object_class]}>{c.object_class}</Badge></td>
                <td className="text-xs">{CLASS_TEXT[c.object_class]}</td>
                <td className="text-right">{fmt(c.objects)}</td><td className="text-right">{fmt(c.value_rows)}</td>
                <td className="pl-4"><div className="h-2 rounded-full bg-gray-100"><div className="h-2 rounded-full bg-sf-primary" style={{ width: `${(100 * Number(c.value_rows)) / total}%` }} /></div></td>
              </tr>
            );
          })}</tbody>
        </table>
      </Card>
      <Card title="Most used authorization objects">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Object</th><th>Description</th><th>Class</th>
            <th className="text-right">Values</th><th className="text-right">Roles</th></tr></thead>
          <tbody>{(d.top ?? []).map((o) => (
            <tr key={o.auth_object} className="border-b border-gray-50"><td className="py-1 font-mono text-xs font-semibold">{o.auth_object}</td>
              <td className="text-xs">{o.text}</td><td><Badge tone={CLASS_TONE[o.object_class]}>{o.object_class}</Badge></td>
              <td className="text-right">{fmt(o.value_rows)}</td><td className="text-right">{fmt(o.roles)}</td></tr>
          ))}</tbody>
        </table>
      </Card>
    </div>
  );
}

function Roles() {
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const list = useAsync(() => api.get<Row[]>(`/security/roles?q=${encodeURIComponent(term)}&limit=150`), [term]);
  const det = useAsync(() => (sel ? api.get<Row>(`/security/roles/${encodeURIComponent(sel)}`) : Promise.resolve(null)), [sel]);
  const d = det.data;
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card title="Roles" className="lg:col-span-2" actions={<form onSubmit={(e) => { e.preventDefault(); setTerm(q); }} className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Role name or description" className="w-56 rounded-lg border border-gray-300 px-2 py-1 text-sm" />
        <Button variant="secondary"><Search className="h-3.5 w-3.5" /></Button></form>}>
        <ErrorBox error={list.error} />
        {list.loading && !list.data ? <Spinner /> : (
          <div className="max-h-[640px] overflow-y-auto">
            <table className="w-full table-fixed text-sm">
              <colgroup><col /><col className="w-14" /><col className="w-14" /><col className="w-14" /></colgroup>
              <thead className="sticky top-0 bg-white"><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Role</th>
                <th className="text-right">Users</th><th className="text-right">Tables</th><th className="text-right">Rows</th></tr></thead>
              <tbody>{(list.data ?? []).map((r) => (
                <tr key={r.agr_name} onClick={() => setSel(r.agr_name)} className={cn('cursor-pointer border-b border-gray-50 hover:bg-sky-50', sel === r.agr_name && 'bg-sky-50')}>
                  <td className="py-1"><div className="truncate font-mono text-xs font-semibold" title={r.agr_name}>{r.agr_name}</div>
                    <div className="truncate text-xs text-gray-500" title={r.text}>{r.text}{r.is_composite ? ' · composite' : ''}{r.is_custom ? ' · custom' : ''}</div></td>
                  <td className="text-right text-xs">{fmt(r.users)}</td><td className="text-right text-xs">{fmt(r.loaded_tables)}</td><td className="text-right text-xs">{fmt(r.row_rules)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="space-y-4 lg:col-span-3">
        {!sel ? <Empty>Select a role to see its organizational levels, data authorizations and the Snowflake mapping.</Empty> : det.loading && !d ? <Spinner /> : d && (
          <>
            <Card title={<span className="font-mono">{d.role.agr_name}</span>}>
              <p className="mb-3 text-sm text-gray-700">{d.role.text}</p>
              <div className="grid gap-3 md:grid-cols-4">
                <Stat label="Snowflake database role" value={<span className="font-mono text-xs">{d.snowflakeRole}</span>} />
                <Stat label="Users today" value={fmt(d.users?.valid_today ?? 0)} hint={`${fmt(d.users?.total ?? 0)} assignments`} />
                <Stat label="Transactions" value={fmt(d.transactions)} hint="not mapped (no Snowflake equivalent)" />
                <Stat label="Authorization objects" value={fmt(d.objects.length)} />
              </div>
              {(d.children.length > 0 || d.parents.length > 0) && (
                <p className="mt-3 text-xs text-gray-600">
                  {d.children.length > 0 && <>Contains: {d.children.map((c: Row) => c.child).join(', ')}. </>}
                  {d.parents.length > 0 && <>Part of: {d.parents.map((p: Row) => p.composite).join(', ')}.</>}
                </p>
              )}
            </Card>
            <Card title="Mapped to Snowflake">
              <div className="grid gap-4 md:grid-cols-2">
                <div><h4 className="mb-1 text-xs font-semibold uppercase text-gray-500">SELECT on loaded tables</h4>
                  {d.loadedTables.length ? d.loadedTables.map((t: Row) => <div key={t.sap_table} className="text-sm"><span className="font-mono">{t.sap_table}</span> <span className="text-xs text-gray-500">via {t.via}</span></div>)
                    : <p className="text-xs text-gray-500">No table authorization for tables this app loads.</p>}</div>
                <div><h4 className="mb-1 text-xs font-semibold uppercase text-gray-500">Row entitlements</h4>
                  {d.rowEntitlements.length ? d.rowEntitlements.slice(0, 20).map((e: Row, i: number) => (
                    <div key={i} className="text-sm"><span className="font-mono text-xs">{e.auth_object}</span> {e.sap_field} = <b>{e.all_values ? 'all values' : `${e.value_low}${e.value_high ? `–${e.value_high}` : ''}`}</b></div>))
                    : <p className="text-xs text-gray-500">No row-level data authorizations.</p>}</div>
              </div>
            </Card>
            <Card title="Organizational levels (AGR_1252)">
              <div className="flex flex-wrap gap-2">{d.orgLevels.filter((o: Row) => o.value_low).map((o: Row, i: number) => (
                <span key={i} className="rounded border border-gray-200 px-2 py-0.5 font-mono text-xs">{o.variable}={o.value_low}{o.value_high ? `–${o.value_high}` : ''}</span>))}
                {!d.orgLevels.some((o: Row) => o.value_low) && <span className="text-xs text-gray-500">No organizational levels maintained (template role: grants no org-dependent access).</span>}</div>
            </Card>
            <Card title="Authorization objects">
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full table-fixed text-sm">
                  <colgroup><col className="w-28" /><col className="w-24" /><col /></colgroup>
                  <tbody>{d.objects.map((o: Row) => {
                    const vals: string[] = typeof o.vals === 'string' ? JSON.parse(o.vals) : o.vals ?? [];
                    return (
                      <tr key={o.auth_object} className="border-b border-gray-50 align-top">
                        <td className="py-1 font-mono text-xs font-semibold">{o.auth_object}</td>
                        <td><Badge tone={CLASS_TONE[o.object_class] ?? 'gray'}>{o.object_class ?? 'other'}</Badge></td>
                        <td className="text-xs"><div className="text-gray-500">{o.text}</div><div className="truncate font-mono" title={vals.join('  ')}>{vals.slice(0, 12).join('  ')}</div></td>
                      </tr>
                    );
                  })}</tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

function DataAccess() {
  const d = useAsync(() => api.get<Access[]>('/security/data-access'));
  if (d.loading && !d.data) return <Spinner label="Resolving authorizations for the tables this app loads" />;
  return (
    <div className="space-y-4">
      <ErrorBox error={d.error} />
      {(d.data ?? []).map((t) => (
        <Card key={t.table} title={<span><span className="font-mono">{t.table}</span> <span className="text-sm font-normal text-gray-500">→ {t.gold}</span></span>}>
          <div className="mb-3 grid gap-3 md:grid-cols-4">
            <Stat label="Authorization group" value={<span className="font-mono">{t.authGroup ?? '—'}</span>} hint="TDDAT / S_TABU_DIS" />
            <Stat label="Roles that may read it" value={fmt(t.roles)} hint="display access via S_TABU_DIS or S_TABU_NAM" />
            <Stat label="…assigned today" value={fmt(t.roles_in_use)} />
            <Stat label="Users" value={fmt(t.users)} hint="through those roles" />
          </div>
          {t.restrictions.length ? (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">Auth object</th><th>SAP field</th><th>Gold column (policy target)</th>
                <th className="text-right">Roles restricted</th><th className="text-right">…all values</th><th>Concrete values</th></tr></thead>
              <tbody>{t.restrictions.map((r) => (
                <tr key={r.authObject + r.field} className="border-b border-gray-50">
                  <td className="py-1"><div className="font-mono text-xs font-semibold">{r.authObject}</div><div className="text-xs text-gray-500">{r.authText}</div></td>
                  <td className="font-mono text-xs">{r.field}</td>
                  <td className="text-xs">{r.goldColumn ? <span className="font-mono">{r.goldColumn}</span> : <Badge tone="amber">{r.tableField} not extracted</Badge>}</td>
                  <td className="text-right">{fmt(r.roles)}</td><td className="text-right">{fmt(r.allValueRoles)}</td>
                  <td className="font-mono text-xs">{r.values.filter(Boolean).slice(0, 8).join(', ') || '—'}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="text-xs text-gray-500">No row-level authorization object restricts this table directly (e.g. KNA1 is restricted per company code through KNB1, which is not loaded).</p>}
        </Card>
      ))}
    </div>
  );
}

const LAYERS: Array<[string, string, string]> = [
  ['RAW', 'RAW.SEC_<AGR_TABLE>_RAW', 'Full snapshot of the allow-listed SAP security tables per sync (VARIANT, run id). Pipeline role only.'],
  ['SILVER', 'SILVER.SEC_ROLE · SEC_ASSIGNMENT · SEC_AUTH_VALUE', 'Typed views: roles with texts and composite/derived flags, assignments with validity, authorization values (deleted excluded).'],
  ['GOLD', 'GOLD.SEC_TABLE_ACCESS · SEC_ROW_ENTITLEMENT · SEC_OBJECT_CLASS', 'Resolved meaning: which role may display which loaded table, which org values per role ($ variables resolved), object classes.'],
  ['SECURITY', '<DB>.SECURITY (generated)', 'Database roles, grants, role hierarchy and row access policies built from Gold. Applied by a security admin after review; never by the app.'],
  ['Data GOLD', 'GOLD.DT_<TABLE>', 'Business tables the policies attach to. Bronze/Silver data layers stay pipeline-only, so policies need to exist on Gold alone.'],
];
const RULES: Array<[string, string, string]> = [
  ['S_TABU_DIS (auth group) / S_TABU_NAM', 'Database role SAP_GRP_<group> with SELECT on the Gold objects of tables in that group (TDDAT)', 'Display only: ACTVT 03 or *'],
  ['Single role (AGR_DEFINE)', 'Database role SAP_ROLE_<role>, granted the group roles it may display', 'Template SAP_* roles without org levels grant nothing org-dependent'],
  ['Composite role (AGR_AGRS)', 'Role hierarchy: GRANT DATABASE ROLE child TO DATABASE ROLE composite', 'Expanded recursively, cycles ignored'],
  ['Org levels $BUKRS / $VKORG / $WERKS … (AGR_1252)', 'Values in SECURITY.SAP_ROW_ENTITLEMENT feeding one row access policy per SAP field', 'Blank = no access; * = all; ranges and prefix patterns kept'],
  ['Row objects (V_VBAK_VKO, F_BKPF_BUK, M_MATE_WRK …)', 'Policy attached to the Gold column holding that field (VKORG → SALES_ORGANIZATION)', 'AND within one authorization, OR across authorizations'],
  ['User assignment (AGR_USERS)', 'GRANT DATABASE ROLE to the account role of the mapped SSO/SCIM user', 'Honour FROM/TO dates with a scheduled re-grant'],
  ['CDS access control (DCL, ACMDCLSRC)', 'Row access policy on Gold tables built from CDS views', 'Concept only: parse DCL conditions per CDS view'],
];
const NOT_MAPPED = [
  ['S_TCODE, S_START, S_SERVICE, S_RFC, S_DEVELOP', 'Application functions: no data meaning in Snowflake.'],
  ['ACTVT other than display (01 create, 02 change, 06 delete…)', 'Replicated data is read-only.'],
  ['P_ORGIN, PLOG (HR)', 'Personnel-number and org-structure logic needs a dedicated model plus masking.'],
  ['Checks coded in ABAP', 'AUTHORITY-CHECK logic that is not in role data cannot be derived.'],
];

function Concept() {
  const [maxRoles, setMaxRoles] = useState(40);
  const s = useAsync(() => api.get<{ sql: string; counts: Row }>(`/security/sql?maxRoles=${maxRoles}`), [maxRoles]);
  return (
    <div className="space-y-6">
      <Card title="Where security lives in the medallion (sap-bdc-medallion-cdc)">
        <div className="space-y-2">{LAYERS.map(([layer, objects, text], i) => (
          <div key={layer} className="flex items-stretch gap-3">
            <div className={cn('flex w-28 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-white',
              ['bg-gray-500', 'bg-sky-600', 'bg-amber-500', 'bg-sf-deeper', 'bg-emerald-600'][i])}>{layer}</div>
            <div className="flex-1 rounded-lg border border-gray-200 px-3 py-2"><div className="font-mono text-xs font-semibold">{objects}</div><div className="text-xs text-gray-600">{text}</div></div>
          </div>
        ))}</div>
        <p className="mt-3 text-xs text-gray-500">Security data follows the same RAW → Silver → Gold path as business data and is reconciled the same way; only the last step,
          applying grants and policies, needs a human with security privileges.</p>
      </Card>
      <Card title="Translation rules">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs uppercase text-gray-500"><th className="py-2">SAP</th><th>Snowflake</th><th>Rule</th></tr></thead>
          <tbody>{RULES.map(([a, b, c]) => <tr key={a} className="border-b border-gray-50 align-top"><td className="py-1.5 text-xs font-semibold">{a}</td><td className="text-xs">{b}</td><td className="text-xs text-gray-600">{c}</td></tr>)}</tbody>
        </table>
      </Card>
      <Card title="Not mapped">
        <ul className="space-y-1 text-sm">{NOT_MAPPED.map(([a, b]) => <li key={a}><span className="font-mono text-xs font-semibold">{a}</span> <span className="text-xs text-gray-600">— {b}</span></li>)}</ul>
      </Card>
      <Card title="Generated Snowflake SQL" actions={<>
        <label className="text-xs text-gray-600">Roles in use (most users first)
          <select value={maxRoles} onChange={(e) => setMaxRoles(Number(e.target.value))} className="ml-2 rounded border border-gray-300 px-1 py-0.5 text-xs">
            {[10, 40, 100, 500].map((n) => <option key={n}>{n}</option>)}</select></label>
      </>}>
        <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Generated for review only. The app never executes this script; nothing has been granted. Review with your security team, then apply with a security administrator.
        </div>
        <ErrorBox error={s.error} />
        {s.loading && !s.data ? <Spinner /> : s.data && (
          <>
            <p className="mb-2 text-xs text-gray-600">{s.data.counts.groups} group roles · {s.data.counts.roles} SAP roles · {s.data.counts.composites} composites · {s.data.counts.policies} row access policies</p>
            <pre className="max-h-[520px] overflow-auto rounded-lg bg-gray-900 p-4 text-xs leading-relaxed text-gray-100">{s.data.sql}</pre>
          </>
        )}
      </Card>
    </div>
  );
}

export default function Security() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Overview');
  const summary = useAsync(() => api.get<Summary>('/security/summary'));
  return (
    <div className="space-y-6">
      <SyncBar onDone={() => summary.reload()} />
      <ErrorBox error={summary.error} />
      {summary.loading && !summary.data ? <Spinner /> : !summary.data?.synced ? (
        <Empty>No SAP security replicated yet. Use <b>Sync SAP security</b> to read the role tables.</Empty>
      ) : (
        <>
          <div className="flex gap-1 border-b border-gray-200">{TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn('-mb-px border-b-2 px-4 py-2 text-sm', tab === t ? 'border-sf-primary font-semibold text-sf-deeper' : 'border-transparent text-gray-500 hover:text-sf-deeper')}>{t}</button>
          ))}</div>
          {tab === 'Overview' && <Overview d={summary.data} />}
          {tab === 'Roles' && <Roles />}
          {tab === 'Data access' && <DataAccess />}
          {tab === 'Mapping concept' && <Concept />}
        </>
      )}
    </div>
  );
}
