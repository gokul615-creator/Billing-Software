import fs from 'node:fs';
import { getStateNameByCode } from '../../shared/constants/gst';
import { BusinessSettingsDTO, SalesInvoiceDTO } from '../../shared/types/api';
import { amountInWordsINR, formatINR } from '../../shared/utils/currency';
import { formatGstRate } from '../../shared/utils/gst';
import { formatQty } from '../../shared/utils/quantity';
import { invoiceService } from './invoice.service';
import { settingsService } from './settings.service';

function escapeHtml(str: string | null | undefined): string {
  return (str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const IST_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

function formatDateDDMMYYYY(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return '';
  const trimmed = isoOrDate.trim();
  const pureMatch = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/.exec(trimmed);
  if (pureMatch) {
    return `${pureMatch[3]}/${pureMatch[2]}/${pureMatch[1]}`;
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime()) && trimmed.includes('T')) {
    return IST_DATE_FMT.format(parsed);
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (!match) return trimmed;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

const DEFAULT_GARUDA_SVG = `<svg width="42" height="42" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="40" height="40" rx="8" fill="#556B2F"/>
  <path d="M20 7L31 13.2V26.8L20 33L9 26.8V13.2L20 7Z" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
  <path d="M9 13.2L20 19.5L31 13.2" stroke="#FFFFFF" stroke-width="2" stroke-linejoin="round"/>
  <path d="M20 19.5V33" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round"/>
  <path d="M14.5 10.2L25.5 16.5" stroke="#E9EEDC" stroke-width="1.8" stroke-linecap="round"/>
</svg>`;

export function buildGstInvoiceHtml(invoice: SalesInvoiceDTO, settings: BusinessSettingsDTO): string {
  const isInterState = invoice.supplyType === 'INTER_STATE';
  const isCompact = settings.defaultInvoiceFormat === 'A4_COMPACT';
  const businessName = invoice.businessNameSnapshot || settings.businessName || 'GARUDA PACKS';
  const businessGstin = invoice.businessGstinSnapshot || settings.gstin;
  const businessAddress =
    invoice.businessAddressSnapshot ||
    [settings.address, settings.city, settings.pincode].filter(Boolean).join(', ');
  const businessStateCode = invoice.businessStateCodeSnapshot || settings.stateCode;
  const businessStateName = getStateNameByCode(businessStateCode) || settings.stateName;

  const logoMarkup = settings.logoDataUrl
    ? `<img src="${escapeHtml(settings.logoDataUrl)}" alt="${escapeHtml(businessName)}" style="width:44px;height:44px;object-fit:contain;border-radius:8px;border:1px solid #C8D0BE;" />`
    : DEFAULT_GARUDA_SVG;

  const gstSummaryMap = new Map<
    string,
    { hsn: string; rateBps: number; taxable: number; cgst: number; sgst: number; igst: number; totalTax: number }
  >();

  for (const item of invoice.items) {
    const key = `${item.hsnCode || 'N/A'}-${item.gstBps}`;
    const prev = gstSummaryMap.get(key) ?? {
      hsn: item.hsnCode || '—',
      rateBps: item.gstBps,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      totalTax: 0,
    };
    prev.taxable += item.taxablePaise;
    prev.cgst += item.cgstPaise;
    prev.sgst += item.sgstPaise;
    prev.igst += item.igstPaise;
    prev.totalTax += item.totalTaxPaise;
    gstSummaryMap.set(key, prev);
  }

  const gstSummaryRows = Array.from(gstSummaryMap.values());

  const statusWatermark =
    invoice.status === 'DRAFT'
      ? '<span class="watermark">DRAFT</span>'
      : invoice.status === 'CANCELLED'
        ? '<span class="watermark cancelled">CANCELLED</span>'
        : '';

  const paymentLabel =
    invoice.paymentStatus === 'PAID'
      ? 'Paid'
      : invoice.paymentStatus === 'PARTIAL'
        ? 'Partial'
        : 'Unpaid';

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(businessName)} - Tax Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page { size: A4; margin: ${isCompact ? '9mm' : '11mm'}; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #1F271D;
      margin: 0;
      font-size: ${isCompact ? '10px' : '11px'};
      line-height: 1.4;
      background: #FFFFFF;
    }
    .sheet {
      position: relative;
      border: 1.5px solid #3F5125;
      border-radius: 6px;
      padding: ${isCompact ? '12px' : '15px'};
    }
    .accent-bar {
      height: 4px;
      background: #556B2F;
      border-radius: 3px 3px 0 0;
      margin: ${isCompact ? '-12px -12px 10px -12px' : '-15px -15px 12px -15px'};
    }
    .watermark {
      position: fixed;
      top: 46%;
      left: 50%;
      transform: translate(-50%, -50%) rotate(-24deg);
      font-size: 68px;
      font-weight: 800;
      color: rgba(63, 81, 37, 0.12);
      pointer-events: none;
      letter-spacing: 8px;
      z-index: 0;
    }
    .watermark.cancelled { color: rgba(166, 61, 50, 0.14); }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 14px;
      border-bottom: 1.5px solid #3F5125;
      padding-bottom: 10px;
      margin-bottom: 11px;
    }
    .brand-row { display: flex; align-items: flex-start; gap: 10px; }
    .company h1 {
      margin: 0 0 2px 0;
      font-size: 18px;
      font-weight: 800;
      color: #283226;
      letter-spacing: 0.4px;
    }
    .company p { margin: 1px 0; color: #3D4539; font-size: 10px; }
    .doc-title { text-align: right; min-width: 195px; }
    .doc-title h2 {
      margin: 0 0 3px 0;
      font-size: 15px;
      font-weight: 800;
      letter-spacing: 0.8px;
      color: #556B2F;
    }
    .doc-title p { margin: 2px 0; font-size: 10px; color: #1F271D; }
    .meta-grid {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 10px;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .box {
      border: 1px solid #AEB8A3;
      border-radius: 5px;
      padding: 8px 10px;
      background: #F8F9F4;
    }
    .box h3 {
      margin: 0 0 4px 0;
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #3F5125;
      border-bottom: 1px solid #D5DCCB;
      padding-bottom: 3px;
    }
    .box p { margin: 2px 0; color: #1F271D; }
    table.items-table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
    table.items-table thead { display: table-header-group; }
    table.items-table tr { break-inside: avoid; page-break-inside: avoid; }
    table.items-table th,
    table.items-table td {
      border: 1px solid #C5CDBB;
      padding: ${isCompact ? '4px 5px' : '5px 6px'};
      font-size: 10px;
      vertical-align: top;
    }
    table.items-table th {
      background: #E9EEDC;
      font-weight: 700;
      text-align: left;
      color: #1F271D;
      border-bottom: 1.5px solid #3F5125;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mono { font-family: Consolas, 'Courier New', monospace; }
    .words {
      border: 1px solid #C5CDBB;
      background: #F3F6EC;
      border-radius: 4px;
      padding: 6px 9px;
      margin-bottom: 10px;
      font-size: 10px;
      color: #1F271D;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .bottom-grid {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
      gap: 12px;
      align-items: start;
      margin-top: 6px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    table.tax-table,
    table.totals-table {
      width: 100%;
      border-collapse: collapse;
    }
    table.tax-table th,
    table.tax-table td {
      border: 1px solid #C5CDBB;
      padding: 4px 6px;
      font-size: 9.5px;
    }
    table.tax-table th {
      background: #F3F6EC;
      font-weight: 700;
      color: #1F271D;
      text-align: left;
    }
    table.totals-table td {
      border: 1px solid #C5CDBB;
      padding: 4px 8px;
      font-size: 10.5px;
      color: #1F271D;
    }
    table.totals-table tr.grand td {
      background: #E9EEDC;
      border-top: 2px solid #3F5125;
      border-bottom: 2px solid #3F5125;
      font-weight: 800;
      font-size: 16px;
      padding: 8px 9px;
      color: #1F271D;
    }
    .footer {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 16px;
      margin-top: 16px;
      padding-top: 10px;
      border-top: 1px dashed #8F9A84;
      font-size: 10px;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sign { text-align: right; min-width: 185px; }
    .sign-line {
      margin-top: 30px;
      border-top: 1px solid #283226;
      padding-top: 3px;
      font-weight: 700;
      color: #1F271D;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="accent-bar"></div>
    ${statusWatermark}
    <div class="header">
      <div class="brand-row">
        ${logoMarkup}
        <div class="company">
          <h1>${escapeHtml(businessName)}</h1>
          ${settings.tagline ? `<p>${escapeHtml(settings.tagline)}</p>` : ''}
          ${businessAddress ? `<p>${escapeHtml(businessAddress)}</p>` : ''}
          <p>
            ${businessGstin ? `<strong>GSTIN:</strong> <span class="mono">${escapeHtml(businessGstin)}</span>` : 'GSTIN: Unregistered'}
            ${businessStateCode ? ` | <strong>State:</strong> ${escapeHtml(businessStateName)} (${escapeHtml(businessStateCode)})` : ''}
          </p>
          ${settings.phone ? `<p><strong>Ph:</strong> ${escapeHtml(settings.phone)}</p>` : ''}
        </div>
      </div>
      <div class="doc-title">
        <h2>TAX INVOICE</h2>
        <p><strong>Invoice #:</strong> <span class="mono">${escapeHtml(invoice.invoiceNumber)}</span></p>
        <p><strong>Date:</strong> ${escapeHtml(formatDateDDMMYYYY(invoice.invoiceDate))}</p>
        ${invoice.dueDate ? `<p><strong>Due Date:</strong> ${escapeHtml(formatDateDDMMYYYY(invoice.dueDate))}</p>` : ''}
        <p><strong>Price List:</strong> ${invoice.priceType === 'RETAIL' ? 'Retail' : 'Wholesale'}</p>
        <p><strong>Supply:</strong> ${isInterState ? 'Inter-State (IGST)' : 'Intra-State (CGST + SGST)'}</p>
      </div>
    </div>

    <div class="meta-grid">
      <div class="box">
        <h3>Billed To (Customer)</h3>
        <p><strong>${escapeHtml(invoice.customerName)}</strong></p>
        ${invoice.customerAddress ? `<p>${escapeHtml(invoice.customerAddress)}</p>` : ''}
        <p>
          ${invoice.customerGstin ? `<strong>GSTIN:</strong> <span class="mono">${escapeHtml(invoice.customerGstin)}</span>` : 'GSTIN: Unregistered'}
          ${invoice.customerStateCode ? ` | <strong>State:</strong> ${escapeHtml(invoice.customerStateName || getStateNameByCode(invoice.customerStateCode))} (${escapeHtml(invoice.customerStateCode)})` : ''}
        </p>
        ${invoice.customerPhone ? `<p><strong>Ph:</strong> ${escapeHtml(invoice.customerPhone)}</p>` : ''}
      </div>
      <div class="box">
        <h3>Payment Summary</h3>
        <p><strong>Payment Status:</strong> ${escapeHtml(paymentLabel)}</p>
        <p><strong>Amount Paid:</strong> <span class="num">${escapeHtml(formatINR(invoice.paidPaise))}</span></p>
        <p><strong>Balance Due:</strong> <strong class="num">${escapeHtml(formatINR(invoice.balancePaise))}</strong></p>
        ${settings.upiId ? `<p><strong>UPI ID:</strong> <span class="mono">${escapeHtml(settings.upiId)}</span></p>` : ''}
      </div>
    </div>

    <table class="items-table">
      <thead>
        <tr>
          <th style="width:24px;">#</th>
          <th>Product Description</th>
          ${!isCompact ? '<th style="width:52px;">HSN</th>' : ''}
          <th class="num" style="width:62px;">Qty</th>
          <th class="num" style="width:66px;">Rate</th>
          <th class="num" style="width:56px;">Disc</th>
          <th class="num" style="width:70px;">Taxable</th>
          <th class="num" style="width:42px;">GST</th>
          ${
            isInterState
              ? '<th class="num" style="width:66px;">IGST</th>'
              : '<th class="num" style="width:58px;">CGST</th><th class="num" style="width:58px;">SGST</th>'
          }
          <th class="num" style="width:76px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${invoice.items
          .map(
            (item, idx) => `<tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(item.productName)}</strong><br/><span class="mono" style="color:#4F584A;font-size:9px;">${escapeHtml(item.sku)}</span></td>
          ${!isCompact ? `<td class="mono">${escapeHtml(item.hsnCode || '—')}</td>` : ''}
          <td class="num">${escapeHtml(formatQty(item.qtyMilli, item.unit))}</td>
          <td class="num">${escapeHtml(formatINR(item.unitPricePaise, { showSymbol: false }))}${item.gstModeSnapshot === 'INCLUSIVE' ? '<br/><span style="color:#5F665A;font-size:8px;">(Incl. GST)</span>' : ''}</td>
          <td class="num">${escapeHtml(formatINR(item.discountPaise, { showSymbol: false }))}</td>
          <td class="num">${escapeHtml(formatINR(item.taxablePaise, { showSymbol: false }))}</td>
          <td class="num">${escapeHtml(formatGstRate(item.gstBps))}</td>
          ${
            isInterState
              ? `<td class="num">${escapeHtml(formatINR(item.igstPaise, { showSymbol: false }))}</td>`
              : `<td class="num">${escapeHtml(formatINR(item.cgstPaise, { showSymbol: false }))}</td><td class="num">${escapeHtml(formatINR(item.sgstPaise, { showSymbol: false }))}</td>`
          }
          <td class="num"><strong>${escapeHtml(formatINR(item.lineTotalPaise, { showSymbol: false }))}</strong></td>
        </tr>`,
          )
          .join('')}
      </tbody>
    </table>

    <div class="words">
      <strong>Total Amount in Words:</strong> ${escapeHtml(amountInWordsINR(invoice.grandTotalPaise))}
    </div>

    <div class="bottom-grid">
      <div>
        ${
          !isCompact
            ? `<table class="tax-table">
          <thead>
            <tr>
              <th>HSN</th>
              <th class="num">GST %</th>
              <th class="num">Taxable Value</th>
              ${
                isInterState
                  ? '<th class="num">IGST</th>'
                  : '<th class="num">CGST</th><th class="num">SGST</th>'
              }
              <th class="num">Total Tax</th>
            </tr>
          </thead>
          <tbody>
            ${gstSummaryRows
              .map(
                (r) => `<tr>
              <td class="mono">${escapeHtml(r.hsn)}</td>
              <td class="num">${escapeHtml(formatGstRate(r.rateBps))}</td>
              <td class="num">${escapeHtml(formatINR(r.taxable, { showSymbol: false }))}</td>
              ${
                isInterState
                  ? `<td class="num">${escapeHtml(formatINR(r.igst, { showSymbol: false }))}</td>`
                  : `<td class="num">${escapeHtml(formatINR(r.cgst, { showSymbol: false }))}</td><td class="num">${escapeHtml(formatINR(r.sgst, { showSymbol: false }))}</td>`
              }
              <td class="num"><strong>${escapeHtml(formatINR(r.totalTax, { showSymbol: false }))}</strong></td>
            </tr>`,
              )
              .join('')}
          </tbody>
        </table>`
            : ''
        }
        ${
          invoice.notes
            ? `<div class="box" style="margin-top:8px;"><h3>Remarks</h3><p>${escapeHtml(invoice.notes)}</p></div>`
            : ''
        }
      </div>

      <div>
        <table class="totals-table">
          <tr><td>Gross Subtotal</td><td class="num">${escapeHtml(formatINR(invoice.subtotalPaise))}</td></tr>
          <tr><td>Discount</td><td class="num">-${escapeHtml(formatINR(invoice.discountPaise))}</td></tr>
          <tr><td>Taxable Value</td><td class="num">${escapeHtml(formatINR(invoice.taxablePaise))}</td></tr>
          ${
            isInterState
              ? `<tr><td>IGST</td><td class="num">${escapeHtml(formatINR(invoice.igstPaise))}</td></tr>`
              : `<tr><td>CGST</td><td class="num">${escapeHtml(formatINR(invoice.cgstPaise))}</td></tr>
                 <tr><td>SGST</td><td class="num">${escapeHtml(formatINR(invoice.sgstPaise))}</td></tr>`
          }
          <tr><td>Round Off</td><td class="num">${escapeHtml(formatINR(invoice.roundOffPaise))}</td></tr>
          <tr class="grand"><td>Grand Total</td><td class="num">${escapeHtml(formatINR(invoice.grandTotalPaise))}</td></tr>
        </table>
      </div>
    </div>

    <div class="footer">
      <div style="max-width:65%;">
        ${invoice.terms ? `<strong>Terms &amp; Conditions:</strong><br/>${escapeHtml(invoice.terms).replace(/\n/g, '<br/>')}` : ''}
        ${settings.invoiceFooterNote ? `<p style="margin-top:6px;color:#3F5125;font-weight:700;">${escapeHtml(settings.invoiceFooterNote)}</p>` : ''}
      </div>
      <div class="sign">
        <p>For <strong>${escapeHtml(businessName)}</strong></p>
        <div class="sign-line">Authorized Signatory</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function renderHtmlInOffscreenWindow(html: string): Promise<import('electron').BrowserWindow> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { BrowserWindow } = require('electron') as typeof import('electron');
  const win = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  return win;
}

export const pdfService = {
  async getInvoiceHtml(invoiceId: number): Promise<{
    invoiceId: number;
    invoiceNumber: string;
    defaultFileName: string;
    html: string;
  }> {
    const [invoice, settings] = await Promise.all([
      invoiceService.getById(invoiceId),
      settingsService.get(),
    ]);
    const html = buildGstInvoiceHtml(invoice, settings);
    const defaultFileName = `${invoice.invoiceNumber.replace(/[/\\:*?"<>|]/g, '_')}.pdf`;
    return {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      defaultFileName,
      html,
    };
  },

  async exportInvoicePdf(invoiceId: number): Promise<{ filePath: string | null }> {
    const { invoiceNumber, defaultFileName, html } = await this.getInvoiceHtml(invoiceId);

    return this.exportHtmlToPdf({
      defaultFileName,
      title: `Save Invoice ${invoiceNumber}`,
      html,
    });
  },

  async printInvoice(invoiceId: number): Promise<{ printed: boolean }> {
    const { html } = await this.getInvoiceHtml(invoiceId);
    const win = await renderHtmlInOffscreenWindow(html);
    try {
      const printed = await new Promise<boolean>((resolve) => {
        win.webContents.print({ silent: false, printBackground: true }, (success) => {
          resolve(success);
        });
      });
      return { printed };
    } finally {
      if (!win.isDestroyed()) win.close();
    }
  },

  async exportHtmlToPdf(input: {
    defaultFileName: string;
    title: string;
    html: string;
  }): Promise<{ filePath: string | null }> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { dialog } = require('electron') as typeof import('electron');
    const result = await dialog.showSaveDialog({
      title: input.title,
      defaultPath: input.defaultFileName,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });

    if (result.canceled || !result.filePath) {
      return { filePath: null };
    }

    const win = await renderHtmlInOffscreenWindow(input.html);
    try {
      const pdfBuffer = await win.webContents.printToPDF({
        pageSize: 'A4',
        printBackground: true,
        margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 },
      });
      fs.writeFileSync(result.filePath, pdfBuffer);
      return { filePath: result.filePath };
    } finally {
      if (!win.isDestroyed()) win.close();
    }
  },
};
