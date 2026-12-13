-- Add GARUDA PACKS business settings columns while preserving existing data
ALTER TABLE "BusinessSettings" ADD COLUMN "logoDataUrl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "BusinessSettings" ADD COLUMN "defaultInvoiceFormat" TEXT NOT NULL DEFAULT 'A4_GST';
ALTER TABLE "BusinessSettings" ADD COLUMN "allowNegativeStock" BOOLEAN NOT NULL DEFAULT false;

-- Upgrade legacy default business name if still untouched
UPDATE "BusinessSettings"
SET "businessName" = 'GARUDA PACKS',
    "tagline" = 'Disposable Products, Packaging Materials & Baking Supplies'
WHERE "id" = 1 AND "businessName" = 'My Wholesale Enterprise';
