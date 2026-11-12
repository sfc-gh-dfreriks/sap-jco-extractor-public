// Thin client for the Express server (/api is proxied to 127.0.0.1:3012 by Vite).
//   - Static (VITE_STATIC=1, the public GitHub Pages build): responses captured from the live app by
//     tools/capture_snapshot.py are served from <base>/data/ (index.json maps "METHOD /path" to a file).
//     Calls that would read live SAP or change anything return a read-only notice instead.
export const STATIC = import.meta.env.VITE_STATIC === '1';
const BASE = import.meta.env.BASE_URL;
export const READ_ONLY_MSG =
  'Read-only snapshot: this action needs a live SAP connection, so it is not available in the public demo.';

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: any) {
    super(message);
  }
}

let index: Promise<Record<string, string>> | null = null;
const loadIndex = () => (index ??= fetch(`${BASE}data/index.json`).then((r) => r.json()));

// Matching ignores the request body: a captured POST (an example CDS simulation, a field match) stands in
// for any body the visitor sends.
async function staticReq<T>(method: string, path: string): Promise<T> {
  const file = (await loadIndex())[`${method} ${path}`];
  if (!file) throw new ApiError(READ_ONLY_MSG, 503, { error: READ_ONLY_MSG });
  const { status, body } = await fetch(`${BASE}data/${file}`).then((r) => r.json());
  if (status >= 400) throw new ApiError(body?.error ?? 'Not available', status, body);
  return body as T;
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (STATIC) return staticReq<T>(method, path);
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? res.statusText, res.status, data);
  return data as T;
}

export const api = {
  get: <T>(p: string) => req<T>('GET', p),
  post: <T>(p: string, b: unknown = {}) => req<T>('POST', p, b),
  put: <T>(p: string, b: unknown) => req<T>('PUT', p, b),
  del: <T>(p: string) => req<T>('DELETE', p),
};

export interface MappedField {
  FIELDNAME: string; POSITION?: string; KEYFLAG?: string; DATATYPE: string; LENG?: string; DECIMALS?: string;
  DOMNAME?: string; ROLLNAME?: string; CHECKTABLE?: string; REFTABLE?: string; REFFIELD?: string;
  FIELDTEXT?: string; SCRTEXT_M?: string; SCRTEXT_L?: string; VALEXI?: string;
  column: string; businessName: string; sfType: string; width: number; readable: boolean; decodable: boolean;
  key: boolean; description: string;
}

export interface SchemaStatus { status: 'missing' | 'match' | 'differs'; missing: string[]; extra: string[] }

export interface ExtractionObject {
  table: string; description: string; fields: string[]; keyFields: string[]; incrementalField: string | null;
  where: string | null; ranges: string[]; highMark: string | null; readFunction?: string; maxRowsPerCall?: number | null; rowWidth?: number; schema?: SchemaStatus | null;
  objectClass?: 'MASTER' | 'TRANSACTION'; flagFields?: string[];
}

export interface Job {
  id: string; table: string; mode: 'full' | 'delta'; status: 'running' | 'succeeded' | 'failed'; step: string;
  startedAt: string; finishedAt?: string; readStats?: string; rowsExtracted?: number; distinctKeys?: number | null; inserted?: number;
  updated?: number; deleted?: number; lowMark?: string | null; highMark?: string | null; capture?: string; reconcile?: string;
  error?: string;
}

/** One row of CAPTURE_CONTROL.VW_CAPTURE_HEALTH (keys lower-cased by the driver). */
export interface CaptureHealth {
  object_name: string; object_class: string; last_run_status: string | null; last_watermark: string | null;
  minutes_since_last_load: number | null; last_full_at: string | null; last_full_rows: number | null;
  metadata_verdict: string | null; missing_columns: string | null; latest_run_rows: number | null; latest_run_keys: number | null;
  source_rows: number | null; silver_rows: number | null; gold_rows: number | null; new_since_full: number | null;
  row_difference: number | null; reconcile_verdict: string | null; reconciled_at: string | null;
}
