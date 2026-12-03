import { BrowserWindow, dialog } from 'electron';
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

export function buildGstInvoiceHtml(invoice: SalesInvoiceDTO, settings: BusinessSettingsDTO): string {
  const isInterState = invoice.supplyType === 'INTER_STATE';
  const businessName = invoice.businessNameSnapshot || settings.businessName;
  const businessGstin = invoice.businessGstinSnapshot || settings.gstin;
  const businessAddress =
    invoice.businessAddressSnapshot ||
    [settings.address, settings.city, settings.pincode].filter(Boolean).join(', ');
  const businessStateCode = invoice.businessStateCodeSnapshot || settings.stateCode;
  const businessStateName = getStateNameByCode(businessStateCode) || settings.stateName;

  // Group GST by HSN & rate for GST Summary Table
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

  const statusBadge =
    invoice.status === 'DRAFT'
      ? '<span class="watermark">DRAFT</span>'
      : invoice.status === 'CANCELLED'
        ? '<span class="watermark cancelled">CANCELLED</span>'
        : '';

  return `<!doctype html>
<html>
<head>
  <meta charset="UTF-8" />
  <title>Tax Invoice ${escapeHtml(invoice.invoiceNumber)}</title>
  <style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; margin: 0; font-size: 11px; line-height: 1.4; }
    .sheet { position: relative; border: 1px solid #cbd5e1; padding: 16px; }
    .watermark { position: absolute; top: 45%; left: 50%; transform: translate(-50%, -50%) rotate(-25deg); font-size: 72px; font-weight: 800; color: rgba(100,116,139,0.12); pointer-events: none; letter-spacing: 8px; }
    .watermark.cancelled { color: rgba(225,29,72,0.14); }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #1e293b; padding-bottom: 10px; margin-bottom: 12px; }
    .company h1 { margin: 0 0 2px 0; font-size: 18px; color: #0f172a; }
    .company p { margin: 1px 0; color: #475569; font-size: 10.5px; }
    .doc-title { text-align: right; }
    .doc-title h2 { margin: 0; font-size: 16px; letter-spacing: 1px; color: #1d4ed8; }
    .doc-title p { margin: 2px 0; font-size: 10.5px; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px; }
    .box { border: 1px solid #e2e8f0; border-radius: 4px; padding: 8px 10px; background: #f8fafc; }
    .box h3 { margin: 0 0 4px 0; font-size: 10px; text-transform: uppercase; letter-spacing: 0.6px; color: #64748b; }
    .box p { margin: 1.5px 0; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 5px 6px; font-size: 10px; }
    th { background: #f1f5f9; font-weight: 700; text-align: left; color: #334155; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: Consolas, monospace; }
    .bottom-grid { display: grid; grid-template-columns: 1.3fr 1fr; gap: 12px; margin-top: 8px; }
    .totals-table td { border: 1px solid #e2e8f0; padding: 4px 8px; }
    .totals-table tr.grand td { background: #eff6ff; font-weight: 700; font-size: 12px; color: #1e3a8a; }
    .words { border: 1px solid #e2e8f0; background: #f8fafc; padding: 6px 8px; margin-bottom: 8px; font-size: 10.5px; }
    .footer { display: flex; justify-content: space-between; margin-top: 18px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 10px; }
    .sign { text-align: right; min-width: 180px; }
    .sign-line { margin-top: 34px; border-top: 1px solid #475569; padding-top: 3px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="sheet">
    ${statusBadge}
    <div class="header">
      <div class="company">
        <h1>${escapeHtml(businessName)}</h1>
        ${settings.tagline ? `<p>${escapeHtml(settings.tagline)}</p>` : ''}
        ${businessAddress ? `<p>${escapeHtml(businessAddress)}</p>` : ''}
        <p>
          ${businessGstin ? `<strong>GSTIN:</strong> <span class="mono">${escapeHtml(businessGstin)}</span>` : 'GSTIN: Unregistered'}
          ${businessStateCode ? ` | <strong>State:</strong> ${escapeHtml(businessStateName)} (${escapeHtml(businessStateCode)})` : ''}
        </p>
        ${settings.phone || settings.email ? `<p>${settings.phone ? `Ph: ${escapeHtml(settings.phone)}` : ''} ${settings.email ? `| ${escapeHtml(settings.email)}` : ''}</p>` : ''}
      </div>
      <div class="doc-title">
        <h2>TAX INVOICE</h2>
        <p><strong>Invoice #:</strong> <span class="mono">${escapeHtml(invoice.invoiceNumber)}</span></p>
        <p><strong>Date:</strong> ${escapeHtml(invoice.invoiceDate.slice(0, 10))}</p>
        ${invoice.dueDate ? `<p><strong>Due Date:</strong> ${escapeHtml(invoice.dueDate.slice(0, 10))}</p>` : ''}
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
        ${invoice.customerPhone ? `<p>Ph: ${escapeHtml(invoice.customerPhone)}</p>` : ''}
      </div>
      <div class="box">
        <h3>Payment & Settlement</h3>
        <p><strong>Status:</strong> ${escapeHtml(invoice.paymentStatus)}</p>
        <p><strong>Paid Amount:</strong> ${escapeHtml(formatINR(invoice.paidPaise))}</p>
        <p><strong>Balance Due:</strong> ${escapeHtml(formatINR(invoice.balancePaise))}</p>
        ${settings.upiId ? `<p><strong>UPI ID:</strong> ${escapeHtml(settings.upiId)}</p>` : ''}
      </div>
    </div>

    <table>
      <thead>
        <tr>
          <th style="width:26px;">#</th>
          <th>Item Description</th>
          <th style="width:60px;">HSN</th>
          <th class="num" style="width:55px;">Qty</th>
          <th class="num" style="width:72px;">Rate</th>
          <th class="num" style="width:62px;">Disc</th>
          <th class="num" style="width:78px;">Taxable</th>
          <th class="num" style="width:45px;">GST</th>
          ${
            isInterState
              ? '<th class="num" style="width:70px;">IGST</th>'
              : '<th class="num" style="width:64px;">CGST</th><th class="num" style="width:64px;">SGST</th>'
          }
          <th class="num" style="width:82px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${invoice.items
          .map(
            (item, idx) => `<tr>
          <td>${idx + 1}</td>
          <td><strong>${escapeHtml(item.productName)}</strong><br/><span class="mono" style="color:#64748b;font-size:9px;">${escapeHtml(item.sku)}</span></td>
          <td class="mono">${escapeHtml(item.hsnCode || '—')}</td>
          <td class="num">${escapeHtml(formatQty(item.qtyMilli, item.unit))}</td>
          <td class="num">${escapeHtml(formatINR(item.unitPricePaise, { showSymbol: false }))}</td>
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
        <table>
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
              <td class="num">${escapeHtml(formatINR(r.totalTax, { showSymbol: false }))}</td>
            </tr>`,
              )
              .join('')}
          </tbody>
        </table>

        ${
          settings.bankName || settings.bankAccountNumber
            ? `<div class="box" style="margin-top:6px;">
                <h3>Bank Account Details</h3>
                <p><strong>Bank:</strong> ${escapeHtml(settings.bankName)} ${settings.bankBranch ? `(${escapeHtml(settings.bankBranch)})` : ''}</p>
                <p><strong>A/C No:</strong> <span class="mono">${escapeHtml(settings.bankAccountNumber)}</span> | <strong>IFSC:</strong> <span class="mono">${escapeHtml(settings.bankIfsc)}</span></p>
              </div>`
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
        ${invoice.terms ? `<strong>Terms & Conditions:</strong><br/>${escapeHtml(invoice.terms).replace(/\n/g, '<br/>')}` : ''}
        ${settings.invoiceFooterNote ? `<p style="margin-top:6px;color:#475569;">${escapeHtml(settings.invoiceFooterNote)}</p>` : ''}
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

async function renderHtmlInOffscreenWindow(html: string): Promise<BrowserWindow> {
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
  async exportInvoicePdf(invoiceId: number): Promise<{ filePath: string | null }> {
    const [invoice, settings] = await Promise.all([
      invoiceService.getById(invoiceId),
      settingsService.get(),
    ]);
    const html = buildGstInvoiceHtml(invoice, settings);
    const safeFileName = `${invoice.invoiceNumber.replace(/[/\\:*?"<>|]/g, '_')}.pdf`;

    return this.exportHtmlToPdf({
      defaultFileName: safeFileName,
      title: `Save Invoice ${invoice.invoiceNumber}`,
      html,
    });
  },

  async printInvoice(invoiceId: number): Promise<{ printed: boolean }> {
    const [invoice, settings] = await Promise.all([
      invoiceService.getById(invoiceId),
      settingsService.get(),
    ]);
    const html = buildGstInvoiceHtml(invoice, settings);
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
