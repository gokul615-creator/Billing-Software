-- Add RBAC User & UserSession tables and audit tracking columns while preserving all existing records
CREATE TABLE "User" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL DEFAULT '',
    "role" TEXT NOT NULL DEFAULT 'EMPLOYEE',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "User_username_key" ON "User"("username");
CREATE INDEX "User_role_idx" ON "User"("role");
CREATE INDEX "User_isActive_idx" ON "User"("isActive");

CREATE TABLE "UserSession" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "tokenHash" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "lastSeenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "UserSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "UserSession_tokenHash_key" ON "UserSession"("tokenHash");
CREATE INDEX "UserSession_userId_idx" ON "UserSession"("userId");
CREATE INDEX "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

-- Audit columns on existing business tables (nullable/defaulted for full backward compatibility)
ALTER TABLE "Product" ADD COLUMN "createdByUserId" INTEGER;
ALTER TABLE "Product" ADD COLUMN "updatedByUserId" INTEGER;
ALTER TABLE "Product" ADD COLUMN "createdByName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Product" ADD COLUMN "updatedByName" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Customer" ADD COLUMN "createdByUserId" INTEGER;
ALTER TABLE "Customer" ADD COLUMN "updatedByUserId" INTEGER;
ALTER TABLE "Customer" ADD COLUMN "createdByName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Customer" ADD COLUMN "updatedByName" TEXT NOT NULL DEFAULT '';

ALTER TABLE "SalesInvoice" ADD COLUMN "createdByUserId" INTEGER;
ALTER TABLE "SalesInvoice" ADD COLUMN "updatedByUserId" INTEGER;
ALTER TABLE "SalesInvoice" ADD COLUMN "createdByName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "SalesInvoice" ADD COLUMN "updatedByName" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Purchase" ADD COLUMN "createdByUserId" INTEGER;
ALTER TABLE "Purchase" ADD COLUMN "updatedByUserId" INTEGER;
ALTER TABLE "Purchase" ADD COLUMN "createdByName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Purchase" ADD COLUMN "updatedByName" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Payment" ADD COLUMN "createdByUserId" INTEGER;
ALTER TABLE "Payment" ADD COLUMN "createdByName" TEXT NOT NULL DEFAULT '';
