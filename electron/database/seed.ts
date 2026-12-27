import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger';

export async function ensureDefaultSeedData(prisma: PrismaClient): Promise<void> {
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      businessName: 'GARUDA PACKS',
      tagline: 'Disposable Products, Packaging Materials & Baking Supplies',
      stateName: 'Tamil Nadu',
      stateCode: '33',
      invoicePrefix: 'INV',
      nextInvoiceNumber: 1,
      purchasePrefix: 'PUR',
      nextPurchaseNumber: 1,
      paymentPrefix: 'PAY',
      nextPaymentNumber: 1,
      expensePrefix: 'EXP',
      nextExpenseNumber: 1,
      financialYearStartMonth: 4,
      defaultInvoiceFormat: 'A4_GST',
      defaultTerms:
        '1. Goods once sold will not be taken back.\n2. All disputes subject to local jurisdiction.',
      invoiceFooterNote: 'Thank you for choosing GARUDA PACKS!',
      enableRoundOff: true,
      allowNegativeStock: false,
      allowEmployeePriceOverride: false,
      autoBackupOnExit: false,
      backupRetentionCount: 10,
    },
  });

  const existingCustomerCount = await prisma.customer.count();
  if (existingCustomerCount === 0) {
    const bizSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
    const walkInStateCode = bizSettings?.stateCode || '33';
    const walkInStateName = bizSettings?.stateName || 'Tamil Nadu';
    await prisma.customer.create({
      data: {
        name: 'Walk-in Retail Customer',
        phone: '',
        gstin: '',
        stateName: walkInStateName,
        stateCode: walkInStateCode,
        defaultPriceType: 'RETAIL',
        notes: 'Default walk-in retail billing customer (no GSTIN required).',
        isActive: true,
      },
    });
    logger.info('Seeded default Walk-in Retail customer', { stateCode: walkInStateCode });
  }
}
