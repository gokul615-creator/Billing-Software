-- Supabase PostgreSQL Row-Level Security (RLS) hardening for GARUDA PACKS
-- Blocks Supabase public Data API (PostgREST anon / authenticated roles) from reading or modifying any table.
-- Only the trusted Node backend API (connecting directly via Postgres role over TLS) accesses the database.

DO $$
DECLARE
  tbl TEXT;
  all_tables TEXT[] := ARRAY[
    'BusinessSettings',
    'Category',
    'Product',
    'Customer',
    'Supplier',
    'SalesInvoice',
    'SalesInvoiceItem',
    'Purchase',
    'PurchaseItem',
    'StockMovement',
    'Payment',
    'PaymentAllocation',
    'Expense',
    'BackupLog',
    'User',
    'UserSession',
    'IdempotencyKey',
    '_prisma_migrations',
    '_app_migrations'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    IF to_regclass(format('public.%I', tbl)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon;', tbl);
      END IF;
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated;', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE USAGE ON SCHEMA public FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated;
    REVOKE USAGE ON SCHEMA public FROM authenticated;
  END IF;
END $$;
