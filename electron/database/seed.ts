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
    logger.info('Seeded default GARUDA PACKS product categories', { count: DEFAULT_CATEGORIES.length });
  }
}
