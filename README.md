# SAP JCo Extractor: public demo

A static, read-only snapshot of the SAP JCo Extractor, the app that extracts SAP tables into Snowflake over
RFC (SAP Java Connector) and builds a RAW → BRONZE → SILVER → GOLD pipeline with SAP business names and
decoded values.

**Live demo:** https://sfc-gh-dfreriks.github.io/sap-jco-extractor-public/

## What is in the snapshot

Every page of the app, captured from a live SAP S/4HANA demo system and a Snowflake account:

- **Connections**: SAP system and Snowflake target status
- **Object Catalog** and **Field Mapper**: ABAP Dictionary search, field selection, keys and delta settings for six objects (ACDOCA, KNA1, LFA1, MARA, VBAK, VBAP)
- **Extraction Jobs**, **Data Preview** and **Pipeline in 3D**: load history, the gold tables with decoded values, and the pipeline
- **Metadata Explorer**: the replicated ABAP Dictionary (DD tables and extractor metadata) and the generated SQL
- **Existing Data**: SAP metadata applied to a table loaded by another tool
- **SAP Documents**: SAP Best Practices attachments loaded to Snowflake
- **CDS Write-back**: simulated RAP / OData changes, with one example simulation per scenario
- **SLT Status**, **ACDOCA Drip Feed** and **SAP Security**: replication status, CDC test results and SAP roles mapped to Snowflake

Actions that would read live SAP or change anything show a read-only notice. System host, user and account
identifiers are replaced with neutral values, and personnel records are not included.

## How it is built

A capture script (kept with the app's source) calls the running app's API with exactly the requests the pages make and writes the
responses to `public/data/` (sanitised). With `VITE_STATIC=1`, `src/lib/api.ts` serves those files instead of
calling the server. GitHub Actions builds and deploys on every push to `main`.

```
VITE_STATIC=1 BASE_PATH=/sap-jco-extractor-public/ npx vite build
```

All SAP data comes from an SAP demo system. Not for production use.
