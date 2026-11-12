import { useState } from 'react';
import Sidebar, { NAV_ITEMS, type PageId } from '@/components/Sidebar';
import Connection from '@/pages/Connection';
import Catalog from '@/pages/Catalog';
import FieldMapper from '@/pages/FieldMapper';
import Jobs from '@/pages/Jobs';
import Metadata from '@/pages/Metadata';
import DataPreview from '@/pages/DataPreview';
import ExistingData from '@/pages/ExistingData';
import Documents from '@/pages/Documents';
import Slt from '@/pages/Slt';
import CdsWriteback from '@/pages/CdsWriteback';
import Security from '@/pages/Security';
import AcdocaDrip from '@/pages/AcdocaDrip';
import Pipeline3D from '@/pages/Pipeline3D';
import { STATIC } from '@/lib/api';

export interface PageProps {
  selected: string | null;
  select: (table: string, goTo?: PageId) => void;
  navigate: (p: PageId) => void;
}

const PAGES: Record<PageId, React.FC<PageProps>> = {
  connection: Connection, catalog: Catalog, mapper: FieldMapper, jobs: Jobs, metadata: Metadata, data: DataPreview, existing: ExistingData, documents: Documents, slt: Slt, cdswrite: CdsWriteback, security: Security, drip: AcdocaDrip, pipeline3d: Pipeline3D,
};

export default function App() {
  const [page, setPage] = useState<PageId>('connection');
  const [selected, setSelected] = useState<string | null>(null);
  const nav = NAV_ITEMS.find((n) => n.id === page)!;
  const Icon = nav.icon;
  const Page = PAGES[page];
  const select = (table: string, goTo?: PageId) => {
    setSelected(table.toUpperCase());
    if (goTo) setPage(goTo);
  };
  return (
    <div className="min-h-screen bg-gray-50">
      <Sidebar activePage={page} onNavigate={setPage} selected={selected} />
      <main className="ml-64 min-h-screen p-6">
        {STATIC && (
          <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
            Static snapshot of the SAP JCo Extractor, captured from a live SAP S/4HANA demo system. Pages show the data
            and metadata as captured; actions that read live SAP or change anything are disabled.
          </div>
        )}
        <div className="mb-6 flex items-center gap-3">
          <Icon className="h-6 w-6 text-sf-primary" />
          <div>
            <h1 className="text-2xl font-bold text-sf-deeper">{nav.label}</h1>
            <p className="text-sm text-gray-500">{nav.hint}</p>
          </div>
        </div>
        <Page selected={selected} select={select} navigate={setPage} />
      </main>
    </div>
  );
}
