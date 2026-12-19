-- Dual Pricing (Retail & Wholesale) migration — strictly backward compatible with existing records
ALTER TABLE "BusinessSettings" ADD COLUMN "allowEmployeePriceOverride" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Product" ADD COLUMN "wholesalePricePaise" BIGINT;
ALTER TABLE "Product" ADD COLUMN "wholesaleGstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE';
ALTER TABLE "Product" ADD COLUMN "retailPricePaise" BIGINT;
ALTER TABLE "Product" ADD COLUMN "retailGstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE';

-- Backfill Wholesale price from existing sellingPricePaise; leave Retail price NULL ("Retail price missing") without guessing
UPDATE "Product"
SET "wholesalePricePaise" = CASE
  WHEN "sellingPricePaise" > 0 THEN "sellingPricePaise"
  ELSE NULL
END;

ALTER TABLE "Customer" ADD COLUMN "defaultPriceType" TEXT NOT NULL DEFAULT 'WHOLESALE';
CREATE INDEX "Customer_defaultPriceType_idx" ON "Customer"("defaultPriceType");

ALTER TABLE "SalesInvoice" ADD COLUMN "priceType" TEXT NOT NULL DEFAULT 'WHOLESALE';
CREATE INDEX "SalesInvoice_priceType_idx" ON "SalesInvoice"("priceType");

ALTER TABLE "SalesInvoiceItem" ADD COLUMN "priceTypeSnapshot" TEXT NOT NULL DEFAULT 'WHOLESALE';
ALTER TABLE "SalesInvoiceItem" ADD COLUMN "gstModeSnapshot" TEXT NOT NULL DEFAULT 'EXCLUSIVE';
ALTER TABLE "SalesInvoiceItem" ADD COLUMN "listPricePaiseSnapshot" BIGINT;
ALTER TABLE "SalesInvoiceItem" ADD COLUMN "isPriceOverridden" BOOLEAN NOT NULL DEFAULT false;
