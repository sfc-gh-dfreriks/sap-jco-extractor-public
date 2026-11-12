import { ArrowLeftRight, Database, Droplets, FilePenLine, DatabaseZap, FileSearch, FileText, ListChecks, PlayCircle, PlugZap, ShieldCheck, Table2, Boxes } from 'lucide-react';
import { cn } from '@/lib/utils';

export type PageId = 'connection' | 'catalog' | 'mapper' | 'jobs' | 'metadata' | 'data' | 'existing' | 'documents' | 'slt' | 'cdswrite' | 'security' | 'drip' | 'pipeline3d';
export interface NavItem { id: PageId; label: string; icon: React.ElementType; hint: string }

export const NAV_ITEMS: NavItem[] = [
  { id: 'connection', label: 'Connections', icon: PlugZap, hint: 'SAP and Snowflake status' },
  { id: 'catalog', label: 'Object Catalog', icon: FileSearch, hint: 'Find SAP tables' },
  { id: 'mapper', label: 'Field Mapper', icon: ListChecks, hint: 'Choose fields, keys, delta' },
  { id: 'jobs', label: 'Extraction Jobs', icon: PlayCircle, hint: 'Run and monitor loads' },
  { id: 'metadata', label: 'Metadata Explorer', icon: Database, hint: 'DD tables and generated SQL' },
  { id: 'data', label: 'Data Preview', icon: Table2, hint: 'Gold table with decoded values' },
  { id: 'pipeline3d', label: 'Pipeline in 3D', icon: Boxes, hint: 'Interactive 3D view: SAP tables → RAW → BRONZE → SILVER → GOLD → Snowflake' },
  { id: 'existing', label: 'Existing Data', icon: DatabaseZap, hint: 'SAP metadata for tables loaded by other tools' },
  { id: 'documents', label: 'SAP Documents', icon: FileText, hint: 'Download attachments and ArchiveLink documents, load them to Snowflake for CoCo' },
  { id: 'cdswrite', label: 'CDS Write-back', icon: FilePenLine, hint: 'Simulated: edit rows of a CDS view and see the RAP / OData change SAP would receive' },
  { id: 'slt', label: 'SLT Status', icon: ArrowLeftRight, hint: 'SAP LT Replication Server configurations, replicated tables and change backlog (read-only)' },
  { id: 'drip', label: 'ACDOCA Drip Feed', icon: Droplets, hint: 'Posts and reverses test journal entries in S/4HANA to test CDC into Snowflake (writes to SAP)' },
  { id: 'security', label: 'SAP Security', icon: ShieldCheck, hint: 'SAP roles and authorizations mapped to Snowflake (concept, nothing applied)' },
];

export default function Sidebar({ activePage, onNavigate, selected }: { activePage: PageId; onNavigate: (p: PageId) => void; selected: string | null }) {
  return (
    <aside className="fixed left-0 top-0 z-40 flex h-screen w-64 flex-col bg-gradient-to-b from-sf-dark to-sf-deeper text-white">
      <div className="flex flex-col gap-1.5 border-b border-white/10 px-5 py-4">
        <img src={`${import.meta.env.BASE_URL}snowflake_logo.svg`} alt="Snowflake" className="h-7 w-auto self-start" />
        <span className="text-lg font-bold tracking-tight">SAP JCo Extractor</span>
        <span className="text-xs text-sf-pale/70">SAP ABAP tables to Snowflake over RFC</span>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-3">
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <li key={item.id}>
                <button onClick={() => onNavigate(item.id)}
                  className={cn('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition',
                    active ? 'bg-white/15 font-semibold text-white' : 'text-sf-pale/80 hover:bg-white/5 hover:text-white')}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="border-t border-white/10 px-5 py-3 text-xs text-sf-pale/70">
        Selected object: <span className="font-mono font-semibold text-white">{selected ?? 'none'}</span>
      </div>
    </aside>
  );
}
