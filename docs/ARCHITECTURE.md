# Architecture & Phased Implementation Plan
## Wholesale Business Billing & Management Software

---

## 1. Confirmed Constraints & Scope

| Attribute | Requirement |
| --- | --- |
| Platform | Windows Desktop (`.exe` NSIS installer via Electron Builder) |
| User Model | Single-user desktop installation |
| Connectivity | 100% offline (zero cloud or external API dependencies) |
| Data Storage | Local SQLite database in Windows `%APPDATA%/<AppName>/data/wholesale.db` |
| Approved Stack | Electron, React, TypeScript, Vite, Tailwind CSS, Node.js, SQLite, Prisma ORM, Zod, Recharts, Electron Builder |

---

## 2. Security & Process Architecture

```text
+-------------------------------------------------------------------+
| Electron Renderer Process (React + Vite + Tailwind + Recharts)    |
|   - nodeIntegration: false                                        |
|   - contextIsolation: true                                        |
|   - sandbox: true                                                 |
|   - No direct fs, path, SQLite, or Prisma access                  |
+---------------------------------+---------------------------------+
                                  | window.api (Typed Preload Bridge)
+---------------------------------v---------------------------------+
| Electron Preload Script (contextBridge)                           |
|   - Exposes domain-scoped async IPC invoke wrappers only          |
+---------------------------------+---------------------------------+
                                  | ipcRenderer.invoke / ipcMain.handle
+---------------------------------v---------------------------------+
| Electron Main Process (Node.js)                                   |
|   - Zod IPC Input Validation Layer                                |
|   - Pure Business Logic & Service Layer (Transactions, GST, Stock)|
|   - Prisma ORM -> SQLite (WAL mode, Foreign Keys ON)              |
|   - Native Windows Dialogs, Print/PDF Engine, Backup/Restore      |
+-------------------------------------------------------------------+
```

### Key Architectural Guarantees
1. **Strict IPC Boundary**: All mutations and queries cross IPC using typed channels (`domain:action`). Every handler validates arguments with Zod schemas before touching services.
2. **Financial Precision**:
   - All money is stored as **64-bit integer paise** (`BigInt` in SQLite/Prisma, safely mapped to integer `number` in DTOs — exact up to ₹90 trillion, avoiding both floating-point drift and 32-bit ₹2.14 Cr overflow).
   - Quantities are stored as **integer milli-units** (`qtyMilli`, where `1.000 = 1000`), supporting both whole units (`PCS`, `BOX`) and decimal weights/volumes (`KG`, `LTR`, `MTR`).
   - GST rates are stored in **basis points** (`gstBps`, e.g., `1800` = `18.00%`).
3. **Transactional Consistency**: Invoice finalization, purchase receiving, cancellation reversals, payment allocations, and stock adjustments execute inside atomic `prisma.$transaction(...)` blocks.
4. **Immutable Financial Audit Trail**: Finalized invoices, received purchases, and active payments cannot be silently deleted; reversals use explicit cancellation or voiding workflows with reasons and reversing stock/ledger entries.
5. **Offline Migration Runner**: In production `.exe`, an embedded SQLite migration runner executes Prisma SQL migrations inside `userData` automatically on startup without requiring npm or Prisma CLI.

---

## 3. Project Folder Structure

```text
Billing-Software/
├── electron/                   # Electron Main Process & Preload
│   ├── main.ts                 # App lifecycle, BrowserWindow, startup init
│   ├── preload.ts              # Secure contextBridge API
│   ├── database/               # PrismaClient singleton, migrator, default seed
│   ├── ipc/                    # Zod-validated IPC handlers by domain
│   ├── services/               # Transactional business services, PDF, backup
│   └── utils/                  # Paths, logging, number-to-words
├── shared/                     # Shared across Main, Preload, Renderer, Tests
│   ├── constants/              # Indian GST state codes, slabs, units, modes
│   ├── schemas/                # Zod schemas for all entities & IPC inputs
│   ├── types/                  # TypeScript DTOs & Window API contract
│   └── utils/                  # Pure currency, quantity & GST calculators
├── src/                        # React Frontend (Renderer)
│   ├── components/             # Layout, UI primitives, billing & common widgets
│   ├── hooks/                  # API, toast, debounce hooks
│   ├── pages/                  # 13 dedicated module pages
│   └── utils/                  # Renderer formatting helpers
├── prisma/
│   ├── schema.prisma           # SQLite schema
│   └── migrations/             # Versioned SQL migrations
├── tests/                      # Vitest unit & database integration tests
├── build/                      # App icon & Windows installer assets
└── docs/                       # Architecture & engineering documentation
```

---

## 4. Database Schema Summary

| Table | Purpose | Key Constraints & Relationships |
| --- | --- | --- |
| `BusinessSettings` | Company profile, GSTIN, state code, bank details, numbering prefixes | Singleton (`id = 1`) |
| `Category` | Product classification | Unique `name`, soft deactivation (`isActive`) |
| `Product` | Catalogue, HSN, prices (paise), GST bps, stock & min threshold (milli) | Unique `sku`, FK `categoryId -> Category` |
| `Customer` | Buyer records, GSTIN, state code, opening balance | Soft deactivation (`isActive`) |
| `Supplier` | Vendor records, GSTIN, state code, opening balance | Soft deactivation (`isActive`) |
| `SalesInvoice` | Sales headers, customer/business snapshots, GST totals, payment status | Unique `invoiceNumber`, FK `customerId` (`Restrict`) |
| `SalesInvoiceItem` | Immutable line snapshots (price, cost, HSN, GST split) | FK `invoiceId` (`Cascade`), FK `productId` (`Restrict`) |
| `Purchase` | Purchase headers, supplier snapshots, GST totals, payment status | Unique `purchaseNumber`, FK `supplierId` (`Restrict`) |
| `PurchaseItem` | Immutable purchase line snapshots | FK `purchaseId` (`Cascade`), FK `productId` (`Restrict`) |
| `StockMovement` | Full audit ledger of every stock IN/OUT change | FK `productId` (`Restrict`) |
| `Payment` | Customer receipts & supplier payouts, mode, ref, status (`ACTIVE`/`VOIDED`) | Unique `receiptNumber`, FK `customerId`/`supplierId` |
| `PaymentAllocation` | Maps payments to specific invoices or purchases (supports partial/multi-bill) | FK `paymentId`, `invoiceId`, `purchaseId` |
| `Expense` | Operating expenses (rent, electricity, transport, salaries, etc.) | Unique `expenseNumber`, status (`ACTIVE`/`VOIDED`) |
| `BackupLog` | Tracks manual, auto, and pre-restore `.db` backups | Local audit log |

---

## 5. Core Business Workflows

1. **Initial Setup**: Configure company name, GSTIN, state code (determines Intra-state CGST+SGST vs Inter-state IGST), invoice prefixes, and bank/UPI details.
2. **Master Data**: Create product categories, products (SKU, HSN, cost/selling price, GST %, min stock), customers, and suppliers.
3. **Purchase Receiving**: Create purchase entry -> Select supplier -> Add items & purchase cost -> Finalize (`RECEIVED`) -> Stock automatically increases (`PURCHASE_IN` in `StockMovement`) & supplier payable increases.
4. **Wholesale Billing**: Create invoice -> Select customer -> Determine supply type from Business State vs Customer State -> Add products (blocks finalizing if stock insufficient) -> Apply item discounts & optional round-off -> Finalize (`FINALIZED`) -> Sequential invoice number generated -> Stock decreases (`SALE_OUT`) -> Optional immediate payment recorded -> Print or Export A4 GST PDF.
5. **Payments & Settlement**: Record customer receipt or supplier payment -> Allocate across open invoices/purchases (full or partial) -> Updates `paidPaise`, `balancePaise`, and `paymentStatus` atomically.
6. **Inventory Control**: Track low-stock alerts (`stockMilli <= minStockMilli`), inspect movement history, perform manual adjustments with mandatory reason (preventing negative stock).
7. **Expenses & Analytics**: Record operational expenses -> Review Dashboard KPIs, Sales/Purchase/Stock/GST/P&L reports -> Export CSV or PDF.
8. **Backup & Restore**: Create verified SQLite snapshot (`VACUUM INTO`) -> Restore from backup with automatic pre-restore safety snapshot.

---

## 6. Phased Implementation Checklist

- [x] **Phase 1: Project Foundation & Architecture**
  - Initialize `package.json`, TypeScript configs, Vite, Tailwind CSS, Electron main/preload/renderer shell, shared financial/GST pure utilities, Zod base helpers, Vitest setup, and build verification.
- [x] **Phase 2: Database & Master Data Modules**
  - Author `prisma/schema.prisma`, generate initial migration, implement offline SQLite migrator + seed, implement Services + IPC + UI for Business Settings, Categories, Products, Customers, and Suppliers.
- [x] **Phase 3: Billing, Purchases & Inventory**
  - Implement atomic Purchase receiving/cancellation, Sales Invoice creation/finalization/cancellation, sequential numbering, GST CGST/SGST vs IGST calculation, Stock movement ledger & manual adjustments, and offline A4 GST Invoice PDF & Print engine.
- [x] **Phase 4: Payments & Financial Management**
  - Implement Customer & Supplier Payment recording with multi-bill partial/full allocation, Payment voiding, Party Ledger & Outstanding views, and Expense management.
- [x] **Phase 5: Dashboard & Analytics**
  - Implement real-time Dashboard KPIs, Recharts sales/purchase/expense charts, low-stock & recent activity widgets, and full Reports module (Daily/Monthly/Annual Sales, Purchase, Stock Valuation, Customer/Supplier Outstanding, GST Summary, Profit & Loss) with CSV & PDF export.
- [x] **Phase 6: Testing, Backups & Windows Packaging**
  - Implement Backup (`VACUUM INTO`) & verified Restore module, write comprehensive automated unit & integration tests (GST, currency, inventory, billing, payments, reports), configure `electron-builder.yml`, build and verify the Windows `.exe` installer, and write final `README.md`.
