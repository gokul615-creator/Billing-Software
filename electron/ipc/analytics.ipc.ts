import { exportCsvSchema, exportHtmlPdfSchema, reportDateRangeSchema } from '../../shared/schemas';
import { dashboardService } from '../services/dashboard.service';
import { pdfService } from '../services/pdf.service';
import { reportService } from '../services/report.service';
import { registerValidatedIpc } from './utils';

export function registerAnalyticsIpcHandlers(): void {
  registerValidatedIpc('dashboard:getSummary', null, () => dashboardService.getSummary());

  registerValidatedIpc('reports:sales', reportDateRangeSchema, (range) =>
    reportService.sales(range),
  );
  registerValidatedIpc('reports:purchases', reportDateRangeSchema, (range) =>
    reportService.purchases(range),
  );
  registerValidatedIpc('reports:stock', null, () => reportService.stock());
  registerValidatedIpc('reports:gst', reportDateRangeSchema, (range) => reportService.gst(range));
  registerValidatedIpc('reports:profitLoss', reportDateRangeSchema, (range) =>
    reportService.profitLoss(range),
  );
  registerValidatedIpc('reports:exportCsv', exportCsvSchema, (payload) =>
    reportService.exportCsv(payload),
  );
  registerValidatedIpc('reports:exportPdf', exportHtmlPdfSchema, (payload) =>
    pdfService.exportHtmlToPdf(payload),
  );
}
