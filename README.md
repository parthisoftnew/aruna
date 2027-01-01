# Aruna Billing — Freight & Courier Invoicing System

Production-grade courier/freight billing, GST/RCM compliance, AWB shipment register, Excel workbook importer, PDF/ZIP invoice generator, and receivables ledger for **ARUNA ENTERPRISES (Chennai)**.

## Core Capabilities
- **Pricing & Tax Engine (`src/lib/`)**: Integer-paise arithmetic, effective-dated customer × route rate cards, configurable ₹100 minimum charge per AWB (`Min charge applied`), GST under RCM (`RCM - YES`) or Forward Charge (`CGST+SGST` intra-state / `IGST` inter-state), nearest-rupee rounding, Indian-numbering Amount in Words, and GSTIN Mod-36 checksum + state-code mismatch validation.
- **Excel Import & Reconciliation (`src/lib/excelParser.ts`)**: Parses Aruna Enterprises monthly invoice workbooks (Customer block, Invoice metadata, Route summary, and Annexure lines) as well as generic column-mapped CSV/XLSX files, flagging summary vs. annexure discrepancies side by side.
- **Invoicing & PDF/ZIP Export (`src/lib/pdfGenerator.ts`)**: Generate Draft invoices (single or bulk monthly), atomically assign sequential `PREFIX-NN/YYYY-YY` numbers via Firestore transactions on Finalise, issue Credit/Debit Notes, cancel-and-reissue, export A4 portrait PDFs with repeated Annexure headers and watermarks, export original-layout `.xlsx` files, or download an entire month's PDFs as a ZIP.
- **Payments, Ageing & Reports**: Record NEFT/RTGS/UPI/Cheque receipts with TDS, allocate across invoices, view `0-30 / 31-60 / 61-90 / 90+` ageing, copy/email reminders, download Customer Ledger PDFs, and export GST/RCM & sales registers.
- **Optional Gemini Analyst (`server.ts`)**: Server-side `@google/genai` (`gemini-4-hydrogen`) wrapper for natural-language ledger queries and Excel import row cleanup (toggleable in Settings).

## Environment Variables
Configure via `.env` (or Settings > Secrets):
- `GEMINI_API_KEY`: Server-side Gemini API key (never exposed to browser code).
- `APP_URL`: Public application URL.
- `PORT`: Server port (defaults to `3000`).

Firebase client configuration is stored in `firebase-applet-config.json`.

## Setup & Commands
```bash
npm install
npm test        # Run Vitest unit tests (money, words, GST, GSTIN, FY, rate resolution)
npm run lint    # TypeScript type-check (tsc --noEmit)
npm run dev     # Start Express + Vite dev server on port 3000
npm run build   # Build production client bundle into dist/
npm start       # Run production Express server (NODE_ENV=production)
```

## Firestore Security Rules (`firestore.rules`)
- Enforces verified Firebase Auth (`email_verified == true`) and role-based access (`Admin`, `Accountant`, `Viewer`).
- Locks finalised/sent/paid invoices against line-item or total edits (only payment balance/status fields can update; adjustments require Credit/Debit Notes).
- Protects `auditLogs` as append-only and restricts `users` listing and `settings` edits to `Admin`.
- Lint rules with `npx eslint firestore.rules`.

## Deployment
### Cloud Run (Full-Stack with Gemini AI)
1. Run `npm run build` to compile client assets into `dist/`.
2. Set `NODE_ENV=production`, `PORT=3000`, and `GEMINI_API_KEY` on your Cloud Run service.
3. Start command: `npm start`.

### Firebase Hosting (Client + Rules)
1. Deploy Firestore rules: `firebase deploy --only firestore:rules`.
2. Build static assets with `npm run build` and deploy `dist/` via `firebase deploy --only hosting` (routing `/api/*` to Cloud Run if using the AI Assistant).
