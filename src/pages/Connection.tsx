import { CheckCircle2, RefreshCw, XCircle } from 'lucide-react';
import type { PageProps } from '@/App';
import { Button, Card, ErrorBox, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync } from '@/lib/useAsync';

type Health = { sap: Record<string, string | boolean>; snowflake: Record<string, string | boolean> };

function Row({ k, v }: { k: string; v: unknown }) {
  return (
    <div className="flex justify-between border-b border-gray-50 py-1.5 text-sm last:border-0">
      <span className="text-gray-500">{k}</span>
      <span className="font-mono text-sf-deeper">{String(v ?? '-')}</span>
    </div>
  );
}

function Status({ ok }: { ok: boolean }) {
  return ok
    ? <span className="flex items-center gap-1 text-sm font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" />Connected</span>
    : <span className="flex items-center gap-1 text-sm font-medium text-red-700"><XCircle className="h-4 w-4" />Unavailable</span>;
}

export default function Connection({ navigate }: PageProps) {
  const { data, error, loading, reload } = useAsync(() => api.get<Health>('/health'));
  return (
    <div className="space-y-6">
      <ErrorBox error={error} />
      <div className="flex justify-end"><Button variant="secondary" onClick={reload} busy={loading}><RefreshCw className="h-3.5 w-3.5" />Re-check</Button></div>
      {loading && !data ? <Spinner label="Checking SAP and Snowflake" /> : data && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="SAP system (RFC via JCo bridge)" actions={<Status ok={Boolean(data.sap.ok)} />}>
            {data.sap.ok ? (
              <>
                <Row k="System ID" v={data.sap['sap.system.id']} />
                <Row k="Client" v={data.sap['sap.client']} />
                <Row k="User" v={data.sap['sap.user']} />
                <Row k="Host" v={data.sap['sap.partner.host']} />
                <Row k="Release / kernel" v={`${data.sap['sap.partner.release']} / ${data.sap['sap.kernel.release']}`} />
                <Row k="RFC_PING" v={`${data.sap['rfc.ping.ms']} ms`} />
                <Row k="JCo" v={data.sap['jco.version']} />
                <Row k="Read function" v={data.sap['read.function']} />
              </>
            ) : <p className="text-sm text-red-700">{String(data.sap.error)}</p>}
          </Card>
          <Card title="Snowflake target" actions={<Status ok={Boolean(data.snowflake.ok)} />}>
            {data.snowflake.ok ? (
              <>
                <Row k="Account" v={data.snowflake.account} />
                <Row k="Role" v={data.snowflake.role} />
                <Row k="Warehouse" v={data.snowflake.warehouse} />
                <Row k="Database" v={data.snowflake.database} />
                <div className="mt-4 rounded-lg bg-gray-50 p-3 text-xs text-gray-600">
                  <div className="mb-1 font-semibold text-sf-deeper">Layout</div>
                  <div><span className="font-mono">RAW</span>: rows as delivered by RFC_READ_TABLE (VARIANT)</div>
                  <div><span className="font-mono">BRONZE</span>: typed views over RAW (no copy)</div>
          <div><span className="font-mono">SILVER</span>: incremental dynamic tables, latest row per key, deletion flags</div>
                  <div><span className="font-mono">GOLD</span>: business names plus decoded domain values</div>
          <div><span className="font-mono">CAPTURE_CONTROL</span>: watermarks, validation, reconciliation, suspended tasks</div>
                  <div><span className="font-mono">SAP_META</span>: DD02L/T, DD03L/T, DD04L/T, DD01L/T, DD07L/T, catalogs, objects</div>
                </div>
              </>
            ) : <p className="text-sm text-red-700">{String(data.snowflake.error)}</p>}
          </Card>
        </div>
      )}
      {data?.sap.ok && data?.snowflake.ok && (
        <div className="flex justify-end"><Button onClick={() => navigate('catalog')}>Choose SAP objects</Button></div>
      )}
    </div>
  );
}
