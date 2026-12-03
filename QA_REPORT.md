# VyaparDesk Wholesale Billing v1.0.0 — Production QA Audit Report

**Audit Date:** 2026-12-02  
**Product:** VyaparDesk Wholesale Billing (`wholesale-billing-software` v1.0.0)  
**Installer Artifact:** `release/WholesaleBilling-Setup.exe` (`135,166,405` bytes, Windows x64 NSIS)  
**Unpacked Executable:** `release/win-unpacked/VyaparDesk Wholesale Billing.exe`  
**Auditor Role:** Senior QA Engineer & Windows Desktop Application Tester

---

## 1. Executive Summary

A full technical, financial, security, and packaging quality audit was performed on **VyaparDesk Wholesale Billing v1.0.0**.

During the audit, **1 critical financial reconciliation bug**, **1 high-severity React state bug**, **1 medium-severity timezone date-boundary bug**, and **1 low-severity backup path validation hardening item** were identified, fixed, and re-verified across the automated test suite, rebuilt Windows `.exe` installer, and packaged `app.asar` runtime.

**Overall Production Readiness:** **CONDITIONAL PASS (Ready for Pilot / Real-World Wholesale Use after Interactive Manual Sign-Off)**  
All backend services, GST/paise arithmetic, atomic SQLite transactions, rollback safety, PDF generation, backup/restore integrity, and Windows installer packaging passed automated verification. Interactive UI click-through, physical printer output, and Windows reboot verification require brief manual human sign-off (marked `NEEDS MANUAL VERIFICATION` below).

---

## 2. Build & Packaging Verification

| Check | Status | Observed Evidence |
| --- | --- | --- |
| TypeScript Strict Compilation (`npm run typecheck`) | **PASS** | `tsc --noEmit && tsc -p tsconfig.electron.json --noEmit` exited with code `0` after all QA fixes. |
| Renderer Bundle (`vite build`) | **PASS** | Transformed `2315` modules cleanly into `dist/index.html`, CSS (`24.32 kB`), and JS (`857.82 kB`). |
| Electron Main/Preload Compilation | **PASS** | Compiled cleanly to `dist-electron/` (`CommonJS`, strict mode). |
| Windows x64 NSIS Installer (`npm run dist:win`) | **PASS** | Generated `release/WholesaleBilling-Setup.exe` (`135,166,405` bytes) and `release/WholesaleBilling-Setup.exe.blockmap`. |
| Electron ASAR & Extra Resources Packaging | **PASS** | Verified `release/win-unpacked/resources/app.asar`, `resources/node_modules/@prisma/client`, `resources/node_modules/.prisma/client/query_engine-windows.dll.node` (`21,182,976` bytes), and `resources/prisma/migrations/20261201063715_init/migration.sql`. |

---

## 3. Automated Test Suite Results (`npm test`)

Executed `vitest run` after final QA bug fixes: **6 test files, 17/17 tests passed** (`5.04s` total).

| Test Suite | Tests | Status | Scope Verified |
| --- | --- | --- | --- |
| [tests/gst-currency.test.ts](file:///e:/biling/Billing-Software/tests/gst-currency.test.ts) | 9 | **PASS** | Paise conversion, Indian numbering format, words, milli-units, CGST+SGST & IGST math, odd-paisa split, round-off, FY numbering, extra bill discount pre-tax distribution. |
| [tests/database-masters.test.ts](file:///e:/biling/Billing-Software/tests/database-masters.test.ts) | 2 | **PASS** | Offline SQLite migration runner, default seeding, settings, categories, products with opening stock movement, customers, suppliers. |
| [tests/billing-inventory.test.ts](file:///e:/biling/Billing-Software/tests/billing-inventory.test.ts) | 2 | **PASS** | Purchase stock increase, overselling rejection, intra-state/inter-state invoices, invoice cancellation stock restoration, negative stock adjustment rejection. |
| [tests/payments-expenses.test.ts](file:///e:/biling/Billing-Software/tests/payments-expenses.test.ts) | 2 | **PASS** | Partial/full customer payment allocation, blocking cancellation of paid invoices, payment voiding balance restoration, supplier payments, expense creation & voiding. |
| [tests/reports-dashboard.test.ts](file:///e:/biling/Billing-Software/tests/reports-dashboard.test.ts) | 1 | **PASS** | Dashboard KPIs, receivables/payables, low-stock count, inventory valuation, outward/inward GST liability, HSN summary, COGS-based Profit & Loss. |
| [tests/backup-restore.test.ts](file:///e:/biling/Billing-Software/tests/backup-restore.test.ts) | 1 | **PASS** | `VACUUM INTO` snapshot creation, post-backup mutation, verified restore, `PRE_RESTORE` safety snapshot creation. |

---

## 4. Module-by-Module Functional Verification

| Module | Backend Service & QA Script | Interactive UI Click-Through | Notes |
| --- | --- | --- | --- |
| Dashboard | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified `todaySalesPaise`, receivables/payables, low-stock count, valuation, and UTC-aligned date boundaries. |
| Business Settings | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified singleton upsert, GSTIN/state code persistence, and sequence counter updates. |
| Category Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified default seed (6 categories), creation, and unique name constraint. |
| Product Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified SKU uniqueness enforcement, opening stock ledger entry, HSN, and GST slab storage. |
| Inventory Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified purchase stock IN, sale stock OUT, cancellation reversals, manual adjustments, and negative-stock block. |
| Purchase Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified IGST/CGST+SGST purchase bills, stock increase, and cancellation guard when payments exist. |
| Sales & Billing | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified draft/finalize/cancel lifecycle, sequential FY numbering, and oversell prevention. |
| Customer Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified creation, live outstanding calculation, and FK delete protection. |
| Supplier Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified creation, live payable calculation, and purchase tracking. |
| Payment Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified partial/full multi-bill allocations, rollback on over-allocation, and voiding. |
| Expense Management | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified expense creation with optional GST and voiding without silent deletion. |
| Reports & Analytics | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified Sales, Purchase, Stock Valuation, GST/HSN, and P&L COGS calculations against independent math. |
| PDF Generation | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified `BrowserWindow.webContents.printToPDF` generates valid `%PDF-` A4 GST invoice (`128,885` bytes) offline. |
| Invoice Printing | **NEEDS MANUAL VERIFICATION** | **NEEDS MANUAL VERIFICATION** | Uses Electron `webContents.print({ silent: false })`; requires physical/Windows virtual printer confirmation. |
| Backup & Restore | **PASS** | **NEEDS MANUAL VERIFICATION** | Verified `VACUUM INTO` backup, non-`.db`/corrupt file rejection, and `PRE_RESTORE` safety snapshot. |

---

## 5. Financial Calculation Verification

Independent hand-calculated checks executed via `qa-comprehensive.cjs` against the compiled `app.asar` services:

| Financial Rule | Independent Expected Result | Observed App Result | Status |
| --- | --- | --- | --- |
| Purchase Inter-State IGST (`5 × ₹5,200 @ 5%`) | Taxable `2600000p`, IGST `130000p`, Total `2730000p` | `2730000p` (`IGST = 130000p`) | **PASS** |
| Intra-State Odd-Paisas + Line Discount + Round-Off (`2.5 × ₹1,250 - 10% @ 18%`) | Gross `312500p`, Disc `31250p`, Taxable `281250p`, Tax `50625p` (`CGST+SGST=50625p`), RoundOff `+25p`, Grand `331900p` | `331900p`, `cgst+sgst = 50625p`, `roundOff = 25p` | **PASS** |
| Extra Bill Discount Accounting Identity (`2 × ₹1,250 - ₹100 @ 18%`) | Subtotal `250000p`, Disc `10000p`, Taxable `240000p`, Tax `43200p`, Grand `283200p` | `subtotal=250000 disc=10000 taxable=240000 tax=43200 grand=283200` | **PASS** (after Bug #1 fix) |
| Partial Payment & Remaining Balance (`₹1,000` paid on `₹3,319`) | `paidPaise = 100000p`, `balancePaise = 231900p`, `paymentStatus = PARTIAL` | `paidPaise = 100000p`, `paymentStatus = PARTIAL` | **PASS** |
| Profit & Loss COGS (`₹2,812.50 + ₹2,400.00` rev; `4.5 × ₹1,000` COGS) | Revenue `521250p`, COGS `450000p`, Gross Profit `71250p` | `rev=521250 cogs=450000 gross=71250` | **PASS** |
| Tax-Inclusive Pricing Mode | Configurable inclusive vs exclusive unit rate | Only Tax-Exclusive pricing is implemented | **Known Limitation** (see §11) |

---

## 6. Offline Testing Results

| Offline Scenario | Status | Notes |
| --- | --- | --- |
| Packaged App Launch Without Vite Dev Server / Node CLI | **PASS** | Launched `VyaparDesk Wholesale Billing.exe` standalone with `ELECTRON_RUN_AS_NODE` unset. |
| Local SQLite Connection & Embedded Migration | **PASS** | Connected to `wholesale.db` in isolated `userData`, ran `20261201063715_init`, seeded 6 categories. |
| Offline Billing, Reports & PDF Generation | **PASS** | Created invoices, ran P&L/GST reports, and rendered `128,885`-byte A4 PDF offline using `data:text/html`. |
| Offline Backup & Restore | **PASS** | `VACUUM INTO` snapshot & integrity-checked restore ran locally with zero network calls. |
| Launch with Physical Network Adapter Disabled | **NEEDS MANUAL VERIFICATION** | No network APIs or external URLs exist in production CSP (`default-src 'self'`), though physical NIC disconnect test was not toggled on host OS. |

---

## 7. Database Integrity Results

| Integrity Check | Status | Observed Evidence |
| --- | --- | --- |
| No Duplicate Invoice Numbers | **PASS** | Atomic counter increment inside `$transaction` + SQLite `SalesInvoice_invoiceNumber_key` unique index. |
| No Unintended Negative Stock | **PASS** | Aggregated line-item stock check blocks overselling; `adjustStock` blocks `afterMilli < 0`. |
| Rollback on Failed Invoice Transaction | **PASS** | Forced overpayment failure mid-`invoiceService.save` rolled back `nextInvoiceNumber` and `stockMilli`. |
| Rollback on Failed Multi-Allocation Payment | **PASS** | Forced failure on 2nd allocation rolled back 1st invoice `paidPaise` and `nextPaymentNumber`. |
| No Orphaned Records (`PRAGMA foreign_keys = ON`) | **PASS** | Raw `DELETE FROM Customer` failed with SQLite `Code 1811: FOREIGN KEY constraint failed`. |
| No Silent Deletion of Financial Records | **PASS** | Finalized invoices, received purchases, active payments, and active expenses require explicit Cancel/Void with reason. |

---

## 8. Windows Compatibility Results

| Check | Status | Observed Evidence |
| --- | --- | --- |
| Silent NSIS Installation (`WholesaleBilling-Setup.exe /S /D=...`) | **PASS** | Installed cleanly with exit code `0`. |
| Desktop Shortcut Creation | **PASS** | Verified `Wholesale Billing Software.lnk` created in Windows Desktop folder (`OneDrive\Documents\Desktop`). |
| Start Menu Shortcut Creation | **PASS** | Verified `Wholesale Billing Software.lnk` created in `%APPDATA%\Microsoft\Windows\Start Menu\Programs\`. |
| Independent App Launch & DB Outside Install Dir | **PASS** | Verified `wholesale.db` created in `UserData\data\wholesale.db`, separate from installation directory. |
| Uninstallation Preserves Business Data | **PASS** | Ran `Uninstall VyaparDesk Wholesale Billing.exe /S` (exit `0`); shortcuts removed while `UserData\data\wholesale.db` remained intact (`preSize === postSize`). |
| Interactive Wizard UI, Reboot Persistence & v1→v2 Upgrade | **NEEDS MANUAL VERIFICATION** | Requires human walkthrough of GUI installer wizard, system reboot, and upgrading over an existing install. |

---

## 9. Security Findings

| Security Area | Status | Findings |
| --- | --- | --- |
| Electron BrowserWindow Hardening | **PASS** | [electron/main.ts](file:///e:/biling/Billing-Software/electron/main.ts) enforces `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, denies `window.open`, and applies strict production CSP (`default-src 'self'`). |
| Preload Bridge Isolation | **PASS** | [electron/preload.ts](file:///e:/biling/Billing-Software/electron/preload.ts) exposes only typed `ipcRenderer.invoke` wrappers via `contextBridge.exposeInMainWorld('api', api)`. |
| IPC Input Validation | **PASS** | All IPC handlers use `registerValidatedIpc` with Zod schemas ([shared/schemas/index.ts](file:///e:/biling/Billing-Software/shared/schemas/index.ts)) and sanitize Prisma errors. |
| Database Access Boundaries | **PASS** | Prisma & SQLite exist strictly in Electron main process; renderer has zero filesystem or DB access. |
| Backup File Handling | **PASS** | Rejects non-`.db` extensions, non-file paths, corrupt files (`PRAGMA integrity_check`), and non-VyaparDesk schemas before touching `wholesale.db`; takes `PRE_RESTORE` backup first. |

---

## 10. Bugs Identified & Fixed During Audit

### Critical Bugs Fixed
1. **Extra Invoice Discount Post-Tax Reconciliation Mismatch** (`shared/utils/gst.ts`, `electron/services/invoice.service.ts`, `electron/services/purchase.service.ts`, `src/pages/BillingPage.tsx`)
   - **Symptom:** Applying `extraDiscountPaise > 0` subtracted the discount after tax while combining it into `discountPaise`, causing `subtotalPaise - discountPaise !== taxablePaise` and `taxablePaise + totalTaxPaise + roundOffPaise !== grandTotalPaise`.
   - **Fix:** Added `calculateLinesWithExtraDiscount` to proportionally distribute extra bill discounts across line items pre-tax (with 1-paisa remainder placed on the highest-taxable line), restoring exact penny-level reconciliation across invoices, GST summaries, PDFs, and P&L reports.

### High / Medium / Low Bugs Fixed
2. **Unstable `useToast()` Context Reference Causing Re-Fetches & Form Resets** (`src/hooks/useToast.tsx`)
   - **Symptom:** `ToastProvider` created a new context object whenever `toasts` state changed (including auto-dismiss after 4.5s), causing `useEffect([..., toast])` hooks across pages (including `SettingsPage`) to re-fetch from SQLite and overwrite unsaved inputs.
   - **Fix:** Memoized `ToastContext` value with `useMemo(..., [notify])`.
3. **Dashboard Date Boundaries Used Local Midnight vs UTC Invoice Dates** (`electron/services/dashboard.service.ts`)
   - **Symptom:** `startOfToday`, `startOfWeek`, and `startOfMonth` used local midnight while `invoiceDate` (`"YYYY-MM-DD"`) is stored at UTC midnight, risking missed "Today's Sales" in UTC-negative timezones.
   - **Fix:** Switched dashboard period boundaries to `Date.UTC(...)`.
4. **Backup Restore File Extension / File-Type Guard** (`electron/services/backup.service.ts`)
   - **Symptom:** `verifyCandidateBackupFile` did not explicitly reject non-`.db` extensions or non-regular files before probing with `PrismaClient`.
   - **Fix:** Added `path.resolve`, `.db` extension check, and `fs.statSync(resolved).isFile()` guard.

---

## 11. Known Limitations

1. **Tax-Exclusive Pricing Only:** Product prices and invoice line rates assume GST-exclusive wholesale pricing. Tax-inclusive reverse-GST calculation is not implemented in v1.0.0.
2. **Unsigned Windows Executable:** `WholesaleBilling-Setup.exe` is not Authenticode code-signed (`no code signing certificate configured`), so Windows SmartScreen may show an "Unknown Publisher" prompt on first run until signed with an organization certificate.
3. **Single-User / Single-Machine Scope:** Designed strictly for single-user offline desktop usage; concurrent multi-PC database sharing over network shares is unsupported.
4. **No Automated Scheduled Background Backups:** Manual backups, external `.db` export, and optional auto-backup on app exit are implemented; timer/cron background backups are not included in v1.0.0.

---

## 12. Production Readiness Assessment

- **Technical & Financial Reliability:** **PASS** — Integer paise/milli-unit arithmetic, atomic SQLite transactions, rollback integrity, and offline migrations are verified by both unit/integration tests (`17/17`) and packaged ASAR verification (`13/13`).
- **Windows Packaging & Persistence:** **PASS** — `WholesaleBilling-Setup.exe` installs cleanly, isolates business data in `%APPDATA%\wholesale-billing-software\data\wholesale.db`, and preserves business records across uninstallation.
- **Recommended Sign-Off Before General Rollout:** Perform a 10-minute manual interactive test on the target Windows PC (clicking through the NSIS wizard UI, entering sample company settings, billing an invoice, printing to the shop's actual printer, and rebooting Windows once to confirm startup persistence).
