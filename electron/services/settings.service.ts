import { BusinessSettings } from '@prisma/client';
import { getStateNameByCode } from '../../shared/constants/gst';
import { BusinessSettingsDTO } from '../../shared/types/api';
import { getDb } from '../database/client';

function mapSettings(row: BusinessSettings): BusinessSettingsDTO {
  return {
    id: row.id,
    businessName: row.businessName,
    legalName: row.legalName,
    tagline: row.tagline,
    gstin: row.gstin,
    pan: row.pan,
    stateName: row.stateName,
    stateCode: row.stateCode,
    address: row.address,
    city: row.city,
    pincode: row.pincode,
    phone: row.phone,
    email: row.email,
    website: row.website,
    bankName: row.bankName,
    bankAccountNumber: row.bankAccountNumber,
    bankIfsc: row.bankIfsc,
    bankBranch: row.bankBranch,
    upiId: row.upiId,
    invoicePrefix: row.invoicePrefix,
    nextInvoiceNumber: row.nextInvoiceNumber,
    purchasePrefix: row.purchasePrefix,
    nextPurchaseNumber: row.nextPurchaseNumber,
    paymentPrefix: row.paymentPrefix,
    nextPaymentNumber: row.nextPaymentNumber,
    expensePrefix: row.expensePrefix,
    nextExpenseNumber: row.nextExpenseNumber,
    financialYearStartMonth: row.financialYearStartMonth,
    defaultTerms: row.defaultTerms,
    invoiceFooterNote: row.invoiceFooterNote,
    enableRoundOff: row.enableRoundOff,
    autoBackupOnExit: row.autoBackupOnExit,
    backupRetentionCount: row.backupRetentionCount,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const settingsService = {
  async get(): Promise<BusinessSettingsDTO> {
    const db = getDb();
    const row = await db.businessSettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });
    return mapSettings(row);
  },

  async update(input: {
    businessName: string;
    legalName: string;
    tagline: string;
    gstin: string;
    pan: string;
    stateName: string;
    stateCode: string;
    address: string;
    city: string;
    pincode: string;
    phone: string;
    email: string;
    website: string;
    bankName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    bankBranch: string;
    upiId: string;
    invoicePrefix: string;
    nextInvoiceNumber: number;
    purchasePrefix: string;
    nextPurchaseNumber: number;
    paymentPrefix: string;
    nextPaymentNumber: number;
    expensePrefix: string;
    nextExpenseNumber: number;
    financialYearStartMonth: number;
    defaultTerms: string;
    invoiceFooterNote: string;
    enableRoundOff: boolean;
    autoBackupOnExit: boolean;
    backupRetentionCount: number;
  }): Promise<BusinessSettingsDTO> {
    const db = getDb();
    const resolvedStateName = input.stateName || getStateNameByCode(input.stateCode);
    const updated = await db.businessSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        ...input,
        stateName: resolvedStateName,
      },
      update: {
        ...input,
        stateName: resolvedStateName,
      },
    });
    return mapSettings(updated);
  },
};
