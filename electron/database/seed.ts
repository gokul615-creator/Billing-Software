import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger';

const DEFAULT_CATEGORIES = [
  {
    name: 'Tissue Papers & Napkins',
    description: 'Facial tissues, paper napkins, kitchen rolls, and table tissues',
  },
  {
    name: 'Paper & Areca Leaf Plates',
    description: 'Paper plates, eco-friendly areca leaf plates (paakku mattai), and bowls',
  },
  {
    name: 'Disposable Cups & Containers',
    description: 'Paper cups, plastic/bio cups, food containers, and lids',
  },
  {
    name: 'Aluminium Foil & Cling Film',
    description: 'Aluminium foil rolls, food-grade cling film, and wrapping sheets',
  },
  {
    name: 'Carry Bags & Packaging Covers',
    description: 'Paper bags, carry bags, poly covers, and parcel packaging materials',
  },
  {
    name: 'Cake Boxes & Baking Supplies',
    description: 'Cake boxes, cake boards, baking cups, parchment sheets, and accessories',
  },
  {
    name: 'Other Disposable Products',
    description: 'Spoons, forks, straws, stirrers, and miscellaneous disposables',
  },
];

async function hasColumn(prisma: PrismaClient, table: string, column: string): Promise<boolean> {
  const cols = await prisma.$queryRawUnsafe<Array<{ name: string }>>(`PRAGMA table_info("${table}")`);
  return cols.some((c) => c.name === column);
}

export async function ensureDefaultSeedData(prisma: PrismaClient): Promise<void> {
  const hasSettingsDualCol = await hasColumn(prisma, 'BusinessSettings', 'allowEmployeePriceOverride');
  if (hasSettingsDualCol) {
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
  } else {
    // Support legacy pre-dual-pricing databases during sequential migration tests
    await prisma.$executeRawUnsafe(`
      INSERT OR IGNORE INTO "BusinessSettings" (
        "id", "businessName", "tagline", "stateName", "stateCode",
        "invoicePrefix", "nextInvoiceNumber", "purchasePrefix", "nextPurchaseNumber",
        "paymentPrefix", "nextPaymentNumber", "expensePrefix", "nextExpenseNumber",
        "financialYearStartMonth", "defaultInvoiceFormat", "defaultTerms",
        "invoiceFooterNote", "enableRoundOff", "allowNegativeStock",
        "autoBackupOnExit", "backupRetentionCount", "updatedAt"
      ) VALUES (
        1, 'GARUDA PACKS', 'Disposable Products, Packaging Materials & Baking Supplies', 'Tamil Nadu', '33',
        'INV', 1, 'PUR', 1, 'PAY', 1, 'EXP', 1, 4, 'A4_GST',
        '1. Goods once sold will not be taken back.\n2. All disputes subject to local jurisdiction.',
        'Thank you for choosing GARUDA PACKS!', 1, 0, 0, 10, CURRENT_TIMESTAMP
      )
    `);
  }

  const existingCategoryCount = await prisma.category.count();
  if (existingCategoryCount === 0) {
    for (const cat of DEFAULT_CATEGORIES) {
      await prisma.category.upsert({
        where: { name: cat.name },
        update: {},
        create: cat,
      });
    }
    logger.info('Seeded default GARUDA PACKS product categories', { count: DEFAULT_CATEGORIES.length });
  }

  const hasCustomerDualCol = await hasColumn(prisma, 'Customer', 'defaultPriceType');
  if (hasCustomerDualCol) {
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
}
