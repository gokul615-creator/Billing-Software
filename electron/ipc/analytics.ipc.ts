import { exportCsvSchema, exportHtmlPdfSchema, reportDateRangeSchema } from '../../shared/schemas';
import { dashboardService } from '../services/dashboard.service';
import { pdfService } from '../services/pdf.service';
import { reportService } from '../services/report.service';
import { registerProtectedIpc } from './utils';

export function registerAnalyticsIpcHandlers(): void {
  registerProtectedIpc('dashboard:getSummary', 'dashboard.view', null, () =>
    dashboardService.getSummary(),
  );

  registerProtectedIpc('reports:sales', 'reports.view', reportDateRangeSchema, (range) =>
    reportService.sales(range),
  );
  registerProtectedIpc('reports:purchases', 'reports.view', reportDateRangeSchema, (range) =>
    reportService.purchases(range, { redactSupplier: true }),
  );
  registerProtectedIpc('reports:stock', 'reports.view', null, () => reportService.stock());
  registerProtectedIpc('reports:gst', 'reports.view', reportDateRangeSchema, (range) =>
    reportService.gst(range),
  );
  registerProtectedIpc('reports:exportCsv', 'reports.view', exportCsvSchema, (payload) =>
    reportService.exportCsv(payload),
  );
  registerProtectedIpc('reports:exportPdf', 'reports.view', exportHtmlPdfSchema, (payload) =>
    pdfService.exportHtmlToPdf(payload),
  );
}
