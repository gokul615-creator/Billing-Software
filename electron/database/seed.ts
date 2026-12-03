import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger';

const DEFAULT_CATEGORIES = [
  { name: 'FMCG & Groceries', description: 'Packaged food, grains, and daily essentials' },
  { name: 'Beverages', description: 'Soft drinks, juices, tea, coffee, and water' },
  { name: 'Personal Care', description: 'Soaps, cosmetics, and hygiene products' },
  { name: 'Household & Cleaning', description: 'Detergents, cleaners, and home supplies' },
  { name: 'Hardware & Electrical', description: 'Tools, cables, fittings, and electrical items' },
  { name: 'Stationery & Packaging', description: 'Paper goods, tapes, cartons, and office supplies' },
];

export async function ensureDefaultSeedData(prisma: PrismaClient): Promise<void> {
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      businessName: 'My Wholesale Enterprise',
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
      defaultTerms:
        '1. Goods once sold will not be taken back.\n2. All disputes subject to local jurisdiction.',
      invoiceFooterNote: 'Thank you for your business!',
      enableRoundOff: true,
      autoBackupOnExit: false,
      backupRetentionCount: 10,
    },
  });

  const existingCategoryCount = await prisma.category.count();
  if (existingCategoryCount === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await prisma.category.upsert({
        where: { name: cat.name },
        update: {},
        create: cat,
      });
    }
    logger.info('Seeded default product categories', { count: DEFAULT_CATEGORIES.length });
  }
}
