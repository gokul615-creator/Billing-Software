# VyaparDesk — Wholesale Business Billing & Management Software

A complete, offline-first Windows desktop ERP application built for real-world wholesale trading operations, GST-compliant invoicing, inventory control, purchase management, party ledgers, financial analytics, and verified database backups.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Key Features](#key-features)
- [Implemented vs Planned Features](#implemented-vs-planned-features)
- [Technology Stack](#technology-stack)
- [System Architecture](#system-architecture)
- [Project Folder Structure](#project-folder-structure)
- [Installation and Setup](#installation-and-setup)
- [Environment Configuration](#environment-configuration)
- [Database Architecture](#database-architecture)
- [Module Documentation](#module-documentation)
- [Application Workflow](#application-workflow)
- [Invoice and GST Functionality](#invoice-and-gst-functionality)
- [Running the Application](#running-the-application)
- [Building and Packaging](#building-and-packaging)
- [Security and Data Management](#security-and-data-management)
- [Troubleshooting](#troubleshooting)
- [Future Enhancements](#future-enhancements)
- [Contributing](#contributing)
- [License](#license)

---

## Project Overview

**VyaparDesk** replaces manual billing books, paper stock registers, and error-prone spreadsheets with a centralized, reliable Windows desktop application tailored to wholesale distributors and traders.

### Core Guarantees
- **100% Offline Desktop Operation**: Runs locally on Windows with zero cloud or internet dependencies.
- **Persistent Local Storage**: Business records live inside the Windows user-data directory (`%APPDATA%\wholesale-billing-software\data\wholesale.db`), protected across application upgrades.
- **Financial Precision**: All monetary amounts are stored as **64-bit integer paise** (`BigInt` in SQLite/Prisma mapped to exact integer `number` values in TypeScript DTOs), quantities use **integer milli-units** (`qtyMilli`, `1.000 = 1000`), and GST rates use **basis points** (`gstBps`, e.g., `1800` = `18.00%`).
- **Transactional Integrity**: Sales finalization, purchase receiving, cancellations, payment allocations, and stock adjustments run inside atomic database transactions (`prisma.$transaction`).
- **Immutable Audit Trail**: Finalized invoices, received purchases, active payments, and active expenses cannot be silently deleted; reversals use explicit cancellation or voiding workflows with mandatory reasons.

---

## Key Features

- **Executive Dashboard**: Total sales, purchases, collections, expenses, customer receivables, supplier payables, inventory valuation, daily/weekly/monthly sales summaries, 6-month Recharts cashflow trend, low-stock alerts, and recent transactions.
- **GST Billing & Invoice Generation**: Multi-item wholesale tax invoices, automatic Intra-state (`CGST + SGST`) vs Inter-state (`IGST`) tax detection, item discounts, optional ₹1 round-off, draft/finalize/cancel lifecycle, sequential FY numbering (`INV/2026-27/0001`), in-app preview, direct Windows printing, and offline A4 PDF export.
- **Product & Category Management**: SKU, barcode, HSN code, unit selection (`PCS`, `BOX`, `KG`, `LTR`, `BAG`, etc.), purchase/selling/MRP prices, GST slabs (`0%`–`28%`), minimum stock alerts, and soft deactivation.
- **Inventory Control**: Automatic stock increases on purchases, automatic deductions on finalized sales, negative-stock prevention, manual stock adjustments with mandatory reasons, and a full `StockMovement` ledger.
- **Purchase Management**: Supplier bill entry, draft/receive/cancel lifecycle, input GST tracking, immediate or deferred supplier payments.
- **Customer & Supplier Ledgers**: Party profiles with GSTIN state-code detection, opening balances, credit limits (customers), and live ledger modals showing all bills and payments.
- **Payment & Expense Management**: Full and partial multi-bill payment allocations, Cash/UPI/Bank Transfer/Cheque/Card modes, payment & expense voiding, and operating expense tracking by category.
- **Reports & Analytics**: Daily/Monthly/Annual Sales, Product-wise Sales, Purchase Register, Stock Valuation, Customer/Supplier Outstanding, GST & HSN Summary, and Profit & Loss statements—with CSV (UTF-8 BOM for Excel) and PDF export.
- **Backup & Disaster Recovery**: Transactionally consistent SQLite backups (`VACUUM INTO`), external `.db` export, optional auto-backup on exit, and verified restore with automatic pre-restore safety snapshots.

---

## Implemented vs Planned Features

### Implemented (Verified in Source & Automated Tests)
- Secure Electron desktop shell (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
- Embedded offline SQLite migration runner (`electron/database/migrator.ts`) and default seeding (`electron/database/seed.ts`)
- Pure deterministic paise, milli-unit, Indian words, and GST calculation engine (`shared/utils/`)
- All 17 core business modules: Dashboard, Billing & Invoices, Products, Categories, Inventory & Stock Ledger, Purchases, Customers, Suppliers, Payments & Allocations, Expenses, GST Engine, Sales/Purchase/Stock/Financial/GST Reports, Business Settings, and Backup & Restore
- Offline A4 GST Tax Invoice PDF export & Windows printing (`electron/services/pdf.service.ts`)
- CSV (Excel-ready UTF-8 BOM) & PDF report exports
- Windows NSIS `.exe` installer packaging configuration (`electron-builder.yml`)

### Planned / Future Possibilities (Not Yet Implemented)
- Hardware barcode scanner focus workflows & custom label printing
- 58mm/80mm ESC/POS thermal receipt printer templates
- Multi-branch synchronization & multi-user role-based authentication
- Automated scheduled background backups & WhatsApp invoice sharing
- Cloud backup sync and AI-based demand forecasting

---

## Technology Stack

| Layer | Technology | Purpose |
| --- | --- | --- |
| Desktop Runtime | Electron `^38.2.0` | Cross-process desktop shell, native Windows dialogs, printing & PDF |
| Frontend UI | React `^19.1.1`, Tailwind CSS `^3.4.17`, Lucide React | Responsive desktop interface and components |
| Build Tool | Vite `^7.1.7` | Fast renderer bundling and HMR development server |
| Language | TypeScript `^5.9.2` | Strict end-to-end static typing across main, preload, shared, and renderer |
| Database & ORM | SQLite + Prisma ORM `^6.16.0` | Local relational storage, schema management, and transactional queries |
| Validation | Zod `^3.25.76` | Schema validation for all IPC boundaries and forms |
| Charts | Recharts `^3.2.1` | Monthly sales, purchases, and expense visualizations |
| Testing | Vitest `^3.2.4` | Unit and SQLite database integration test suites |
| Packaging | Electron Builder `^26.0.12` | Windows x64 NSIS `.exe` installer generation |

---

## System Architecture

```text
+-------------------------------------------------------------------+
| Renderer Process (React + Vite + Tailwind + Recharts)             |
|   - Strict CSP, contextIsolation: true, nodeIntegration: false    |
|   - Communicates exclusively via typed window.api bridge          |
+---------------------------------+---------------------------------+
                                  | contextBridge (electron/preload.ts)
+---------------------------------v---------------------------------+
| IPC Boundary (electron/ipc/*.ipc.ts)                              |
|   - registerValidatedIpc() validates every payload using Zod      |
|   - Standardized ApiResult<T> envelope ({ ok: true/false })       |
+---------------------------------+---------------------------------+
                                  |
+---------------------------------v---------------------------------+
| Main Process Service Layer (electron/services/*.service.ts)       |
|   - Atomic prisma.$transaction() blocks for billing/stock/payments|
|   - Pure shared GST & paise calculation verification              |
|   - Offscreen BrowserWindow A4 PDF & Windows Print engine         |
|   - SQLite VACUUM INTO backup & integrity-checked restore         |
+---------------------------------+---------------------------------+
                                  |
+---------------------------------v---------------------------------+
| Local SQLite Database (WAL mode, Foreign Keys ON)                 |
|   %APPDATA%\wholesale-billing-software\data\wholesale.db          |
+-------------------------------------------------------------------+
```

---

## Project Folder Structure

```text
Billing-Software/
├── electron/
│   ├── main.ts                        # Electron entry, single-instance lock, startup bootstrap
│   ├── preload.ts                     # Secure contextBridge API exposure (window.api)
│   ├── database/
│   │   ├── client.ts                  # PrismaClient singleton, SQLite WAL/FK pragmas
│   │   ├── migrator.ts                # Embedded offline SQLite migration runner
│   │   └── seed.ts                    # Default BusinessSettings & initial categories
│   ├── ipc/
│   │   ├── index.ts                   # Master IPC registration
│   │   ├── utils.ts                   # Zod validation & Prisma error mapper
│   │   ├── masters.ipc.ts             # Settings, Categories, Products, Customers, Suppliers
│   │   ├── transactions.ipc.ts        # Inventory, Invoices, Purchases, PDF/Print
│   │   ├── finance.ipc.ts             # Payments & Expenses
│   │   ├── analytics.ipc.ts           # Dashboard, Reports, CSV/PDF exports
│   │   └── backup.ipc.ts              # Backup & Restore IPC handlers
│   ├── services/                      # Core transactional business logic services
│   └── utils/
│       ├── paths.ts                   # Resolves %APPDATA% data, backup, log, migration paths
│       └── logger.ts                  # File + console logger
├── shared/
│   ├── constants/gst.ts               # Indian GST state codes, slabs, units, payment/expense enums
│   ├── schemas/index.ts               # Shared Zod validation schemas
│   ├── types/api.ts                   # Shared TypeScript DTOs & ElectronApi interface
│   └── utils/
│       ├── currency.ts                # Paise conversions, INR formatting, amount in words
│       ├── quantity.ts                # Milli-unit quantity helpers
│       └── gst.ts                     # Deterministic GST & document totals engine
├── src/
│   ├── main.tsx                       # React entry point
│   ├── App.tsx                        # Module router & application shell wiring
│   ├── index.css                      # Tailwind base styles & tabular-nums utility
│   ├── lib/api.ts                     # IPC ApiResult unwrapping helper
│   ├── hooks/useToast.tsx             # Toast notification provider
│   ├── components/
│   │   ├── layout/AppShell.tsx        # Sidebar navigation & top bar
│   │   ├── common/SearchInput.tsx     # Reusable search bar
│   │   └── ui/                        # Button, Input, Select, CurrencyInput, Modal, ConfirmDialog, Badge, Card, EmptyState
│   └── pages/                         # 13 dedicated module pages
├── prisma/
│   ├── schema.prisma                  # Complete SQLite relational schema
│   └── migrations/                    # Versioned SQL migration scripts
├── tests/                             # Vitest unit & SQLite integration tests
├── docs/ARCHITECTURE.md               # Architecture & phased implementation log
├── electron-builder.yml               # Windows NSIS installer packaging configuration
├── package.json
├── tsconfig.json
├── tsconfig.electron.json
├── vite.config.ts
└── tailwind.config.js
```

---

## Installation and Setup

### Prerequisites
- **Windows 10 / Windows 11 (x64)**
- **Node.js** `v20+` (verified on `v24.13.0`) and **npm** `v10+` (verified on `11.6.2`)

### Steps
```powershell
git clone https://github.com/gokul615-creator/Billing-Software.git
cd Billing-Software
npm install
npm run prisma:generate
```

> **Note:** You do not need to manually configure a database server or run external migration tools for normal desktop usage. On startup, the Electron main process automatically creates `%APPDATA%\wholesale-billing-software\data\wholesale.db`, applies embedded SQLite migrations, and seeds initial defaults.

---

## Environment Configuration

The packaged desktop application requires **no `.env` file** at runtime:
- `electron/main.ts` resolves `%APPDATA%\wholesale-billing-software\data\wholesale.db` dynamically via `app.getPath('userData')` and passes it directly to `PrismaClient`.
- Only Prisma CLI commands during development (`npx prisma migrate dev`) read `DATABASE_URL` when modifying `prisma/schema.prisma`, e.g.:
  ```powershell
  $env:DATABASE_URL="file:./temp_migrate.db"
  npx prisma migrate dev --name describe_change
  ```

---

## Database Architecture

The SQLite schema ([prisma/schema.prisma](file:///e:/biling/Billing-Software/prisma/schema.prisma)) enables `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and `PRAGMA busy_timeout = 5000`.

### Core Entities & Relationships

| Entity | Role | Key Relationships & Constraints |
| --- | --- | --- |
| `BusinessSettings` | Singleton (`id = 1`) company profile, GSTIN, state code, bank/UPI details, document sequence counters | Tracks `nextInvoiceNumber`, `nextPurchaseNumber`, `nextPaymentNumber`, `nextExpenseNumber` |
| `Category` | Product groups | Unique `name`; `onDelete: SetNull` on `Product` |
| `Product` | Product catalogue, HSN, purchase/selling/MRP prices (paise), GST bps, `stockMilli`, `minStockMilli` | Unique `sku`; linked to `SalesInvoiceItem`, `PurchaseItem`, `StockMovement` |
| `Customer` | Buyer records, GSTIN, state code, opening balance, credit limit | `onDelete: Restrict` on `SalesInvoice` |
| `Supplier` | Vendor records, GSTIN, state code, opening balance | `onDelete: Restrict` on `Purchase` |
| `SalesInvoice` | Sales headers, customer/business snapshots, GST totals, payment status (`UNPAID`/`PARTIAL`/`PAID`) | Unique `invoiceNumber`; `DRAFT` \| `FINALIZED` \| `CANCELLED` |
| `SalesInvoiceItem` | Immutable line snapshots (`unitPricePaise`, `costPricePaiseSnapshot`, `gstBps`, tax split) | `onDelete: Cascade` from `SalesInvoice` |
| `Purchase` | Purchase bills, supplier snapshots, GST totals, payment status | Unique `purchaseNumber`; `DRAFT` \| `RECEIVED` \| `CANCELLED` |
| `PurchaseItem` | Immutable purchase line snapshots | `onDelete: Cascade` from `Purchase` |
| `StockMovement` | Full stock audit log (`beforeMilli`, `qtyChangeMilli`, `afterMilli`, `movementType`, `reason`) | `OPENING_STOCK`, `PURCHASE_IN`, `SALE_OUT`, `SALE_CANCEL_IN`, `PURCHASE_CANCEL_OUT`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT` |
| `Payment` | Customer receipts & supplier payouts, mode, reference, `ACTIVE` \| `VOIDED` | Unique `receiptNumber` |
| `PaymentAllocation` | Maps a payment to one or more invoices or purchases (partial or full) | `onDelete: Cascade` from `Payment`; `Restrict` on `SalesInvoice`/`Purchase` |
| `Expense` | Operating expenses (`RENT`, `ELECTRICITY`, `SALARY`, `TRANSPORT`, etc.) | Unique `expenseNumber`; `ACTIVE` \| `VOIDED` |
| `BackupLog` | Audit log of `MANUAL`, `AUTO`, and `PRE_RESTORE` database snapshots | Stores file path and byte size |

---

## Module Documentation

1. **Dashboard** (`src/pages/DashboardPage.tsx`, `electron/services/dashboard.service.ts`): Real-time KPIs, today/7-day/monthly sales, 6-month Recharts cashflow bar chart, low-stock alerts, recent invoices & purchases.
2. **Billing & Invoices** (`src/pages/BillingPage.tsx`, `electron/services/invoice.service.ts`, `electron/services/pdf.service.ts`): Draft or finalize GST invoices, oversell prevention, automatic stock deduction, optional immediate payment recording, invoice cancellation with stock restoration, A4 PDF export, and Windows print dialog.
3. **Products & Categories** (`src/pages/ProductsPage.tsx`, `src/pages/CategoriesPage.tsx`): Full CRUD, SKU/HSN/GST slab setup, opening stock logging, search & category/low-stock filtering, soft deactivation.
4. **Inventory** (`src/pages/InventoryPage.tsx`, `electron/services/inventory.service.ts`): Stock health dashboard, cost valuation, manual IN/OUT stock adjustments with negative-stock guard and mandatory reason, chronological movement ledger.
5. **Purchases** (`src/pages/PurchasesPage.tsx`, `electron/services/purchase.service.ts`): Supplier bill creation, draft/receive/cancel lifecycle, automatic stock addition, latest purchase cost tracking, and supplier payment recording.
6. **Customers & Suppliers** (`src/pages/CustomersPage.tsx`, `src/pages/SuppliersPage.tsx`): Party profiles with automatic state detection from 15-character GSTIN, live receivable/payable calculations, and in-modal transaction ledgers.
7. **Payments** (`src/pages/PaymentsPage.tsx`, `electron/services/payment.service.ts`): Receive customer payments or pay suppliers, auto-allocate FIFO or manually allocate partial amounts across unpaid bills, and void erroneous payments cleanly.
8. **Expenses** (`src/pages/ExpensesPage.tsx`, `electron/services/expense.service.ts`): Record categorized business expenses with optional input GST and voiding support.
9. **Reports & GST** (`src/pages/ReportsPage.tsx`, `electron/services/report.service.ts`): Sales (Daily/Monthly/Annual + Product-wise), Purchase Register, Stock Valuation, Party Outstanding, GST & HSN Summary (Outward vs Inward ITC), and Profit & Loss (using COGS snapshots), with CSV & PDF exports.
10. **Business Settings** (`src/pages/SettingsPage.tsx`, `electron/services/settings.service.ts`): Configure company details, GSTIN, state code, bank/UPI info, document numbering prefixes/counters, default invoice terms, ₹1 round-off, and auto-backup on exit.
11. **Backup & Restore** (`src/pages/BackupPage.tsx`, `electron/services/backup.service.ts`): Create `VACUUM INTO` backups, export `.db` files to external drives, open backups folder, and restore from `.db` files after SQLite `integrity_check` and automatic `PRE_RESTORE` backup.

---

## Application Workflow

1. Open **Business Settings** and configure your company name, GSTIN, Business State Code, bank details, and invoice prefixes.
2. Add **Categories** and **Products** (SKU, HSN code, purchase/selling price, GST rate, minimum stock threshold).
3. Add **Customers** and **Suppliers** (with GSTIN and state codes).
4. Record incoming stock in **Purchases** (`Receive & Update Stock`) to increase warehouse inventory automatically.
5. Create wholesale tax bills under **Sales & Billing** (`New GST Invoice`), verify CGST+SGST or IGST breakdown, finalize to deduct stock, and print or export A4 PDF.
6. Settle pending customer or supplier bills in **Payments** (full, partial, or multi-bill allocation).
7. Log overheads in **Expenses** and review **Dashboard** + **Reports & GST** for P&L, tax liability, and stock valuation.
8. Create regular backups in **Backup & Restore** (or enable auto-backup on exit).

---

## Invoice and GST Functionality

- **Intra-State Supply (`INTRA_STATE`)**: Applied when Business State Code matches Party State Code (or party state is unspecified). Tax splits evenly into `CGST` and `SGST` (`cgstPaise = Math.floor(totalTax / 2)`, `sgstPaise = totalTax - cgstPaise`), ensuring `cgst + sgst === totalTax` down to the exact paisa.
- **Inter-State Supply (`INTER_STATE`)**: Applied when Business State Code differs from Party State Code. Tax is calculated as `IGST`.
- **Historical Snapshots**: Invoices store snapshots of business details, customer details, product name/SKU/HSN/unit, selling price, cost price, and tax values at finalization time. Later product or party edits never mutate historical tax invoices.
- **A4 GST Tax Invoice Layout**: Includes company/buyer GSTIN, place of supply, itemized HSN/qty/rate/discount/taxable/tax columns, HSN-wise GST summary table, total amount in Indian words, bank/UPI details, and authorized signatory block.

---

## Running the Application

### Development Mode (Vite HMR + Electron)
```powershell
npm run dev
```

### Type Checking & Automated Tests
```powershell
npm run typecheck
npm test
```

### Production Local Build Check
```powershell
npm run build
```

---

## Building and Packaging

To generate the standalone Windows installer (`.exe`):

```powershell
npm run dist:win
```

Output artifacts are written to `release/`:
- Windows NSIS installer: `release/WholesaleBilling-Setup.exe`
- Unpacked application directory: `release/win-unpacked/`

The packaging config ([electron-builder.yml](file:///e:/biling/Billing-Software/electron-builder.yml)) bundles Prisma client/engine binaries (`node_modules/.prisma` and `node_modules/@prisma/client`) and `prisma/migrations` inside `resources/` so fresh installations work completely offline.

---

## Security and Data Management

- **Renderer Isolation**: `nodeIntegration` is `false`, `contextIsolation` is `true`, `sandbox` is `true`, external window popups are denied (`setWindowOpenHandler`), and strict Content Security Policy headers are enforced in `electron/main.ts`.
- **IPC Input Validation**: Every IPC channel passes through `registerValidatedIpc` with strict Zod schema validation.
- **Duplicate & Over-Deletion Guards**:
  - Invoice, purchase, payment, and expense numbers are assigned inside atomic transactions with `@unique` database constraints.
  - Finalized invoices/purchases cannot be edited or hard-deleted; cancellations reverse stock and block if active payments exist.
  - Active products/customers/suppliers use soft deactivation (`isActive = false`).
- **Database Storage Location**:
  - Active DB: `%APPDATA%\wholesale-billing-software\data\wholesale.db`
  - Backups: `%APPDATA%\wholesale-billing-software\backups\`
  - Logs: `%APPDATA%\wholesale-billing-software\logs\`

---

## Troubleshooting

- **Prisma Client missing or build fails on TypeScript types**: Run `npm run prisma:generate` and re-run `npm run typecheck`.
- **Database locked or restore fails**: Ensure no external SQLite browser has `wholesale.db` open, then retry from **Backup & Restore**.
- **Wrong GST type (CGST+SGST vs IGST) on invoice**: Verify both **Business State** in **Business Settings** and the customer/supplier **State (Place of Supply)** have accurate 2-digit Indian GST state codes.
- **Cannot cancel invoice or purchase**: Void any linked active payment receipts/payouts in **Payments** first, then cancel the invoice or purchase.
- **Check application logs**: Inspect daily log files at `%APPDATA%\wholesale-billing-software\logs\app-YYYY-MM-DD.log`.

---

## Future Enhancements

- Barcode scanner input and custom barcode sticker printing
- 58mm / 80mm thermal POS receipt printing
- Multi-branch inventory & multi-user RBAC login
- Automated scheduled daily/weekly backups
- WhatsApp / email PDF invoice sharing
- Optional encrypted cloud backup sync & demand forecasting

---

## Contributing

1. Fork or branch from `main`.
2. Ensure `npm run typecheck`, `npm test`, and `npm run build` pass without errors before opening a pull request.
3. Follow the strict IPC + Zod + Prisma `$transaction` architecture and preserve integer paise precision.

---

## License

MIT License.
