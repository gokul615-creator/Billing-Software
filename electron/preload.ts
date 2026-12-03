import { contextBridge, ipcRenderer } from 'electron';
import type { ElectronApi } from '../shared/types/api';

const api: ElectronApi = {
  app: {
    getInfo: () => ipcRenderer.invoke('app:getInfo'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (payload) => ipcRenderer.invoke('settings:update', payload),
  },
  categories: {
    list: () => ipcRenderer.invoke('categories:list'),
    create: (payload) => ipcRenderer.invoke('categories:create', payload),
    update: (payload) => ipcRenderer.invoke('categories:update', payload),
  },
  products: {
    list: (filter) => ipcRenderer.invoke('products:list', filter),
    getById: (id) => ipcRenderer.invoke('products:getById', id),
    create: (payload) => ipcRenderer.invoke('products:create', payload),
    update: (payload) => ipcRenderer.invoke('products:update', payload),
    toggleActive: (id, isActive) => ipcRenderer.invoke('products:toggleActive', { id, isActive }),
  },
  inventory: {
    adjustStock: (payload) => ipcRenderer.invoke('inventory:adjustStock', payload),
    listMovements: (filter) => ipcRenderer.invoke('inventory:listMovements', filter),
  },
  customers: {
    list: (search) => ipcRenderer.invoke('customers:list', search),
    getById: (id) => ipcRenderer.invoke('customers:getById', id),
    create: (payload) => ipcRenderer.invoke('customers:create', payload),
    update: (payload) => ipcRenderer.invoke('customers:update', payload),
    toggleActive: (id, isActive) => ipcRenderer.invoke('customers:toggleActive', { id, isActive }),
  },
  suppliers: {
    list: (search) => ipcRenderer.invoke('suppliers:list', search),
    getById: (id) => ipcRenderer.invoke('suppliers:getById', id),
    create: (payload) => ipcRenderer.invoke('suppliers:create', payload),
    update: (payload) => ipcRenderer.invoke('suppliers:update', payload),
    toggleActive: (id, isActive) => ipcRenderer.invoke('suppliers:toggleActive', { id, isActive }),
  },
  invoices: {
    list: (filter) => ipcRenderer.invoke('invoices:list', filter),
    getById: (id) => ipcRenderer.invoke('invoices:getById', id),
    save: (payload) => ipcRenderer.invoke('invoices:save', payload),
    cancel: (payload) => ipcRenderer.invoke('invoices:cancel', payload),
    deleteDraft: (id) => ipcRenderer.invoke('invoices:deleteDraft', id),
    exportPdf: (id) => ipcRenderer.invoke('invoices:exportPdf', id),
    print: (id) => ipcRenderer.invoke('invoices:print', id),
  },
  purchases: {
    list: (filter) => ipcRenderer.invoke('purchases:list', filter),
    getById: (id) => ipcRenderer.invoke('purchases:getById', id),
    save: (payload) => ipcRenderer.invoke('purchases:save', payload),
    cancel: (payload) => ipcRenderer.invoke('purchases:cancel', payload),
    deleteDraft: (id) => ipcRenderer.invoke('purchases:deleteDraft', id),
  },
  payments: {
    list: (filter) => ipcRenderer.invoke('payments:list', filter),
    create: (payload) => ipcRenderer.invoke('payments:create', payload),
    voidPayment: (payload) => ipcRenderer.invoke('payments:voidPayment', payload),
  },
  expenses: {
    list: (filter) => ipcRenderer.invoke('expenses:list', filter),
    create: (payload) => ipcRenderer.invoke('expenses:create', payload),
    voidExpense: (payload) => ipcRenderer.invoke('expenses:voidExpense', payload),
  },
  dashboard: {
    getSummary: () => ipcRenderer.invoke('dashboard:getSummary'),
  },
  reports: {
    sales: (range) => ipcRenderer.invoke('reports:sales', range),
    purchases: (range) => ipcRenderer.invoke('reports:purchases', range),
    stock: () => ipcRenderer.invoke('reports:stock'),
    gst: (range) => ipcRenderer.invoke('reports:gst', range),
    profitLoss: (range) => ipcRenderer.invoke('reports:profitLoss', range),
    exportCsv: (payload) => ipcRenderer.invoke('reports:exportCsv', payload),
    exportPdf: (payload) => ipcRenderer.invoke('reports:exportPdf', payload),
  },
  backup: {
    list: () => ipcRenderer.invoke('backup:list'),
    createNow: (notes) => ipcRenderer.invoke('backup:createNow', notes),
    exportToPath: () => ipcRenderer.invoke('backup:exportToPath'),
    restoreFromFile: (filePath) => ipcRenderer.invoke('backup:restoreFromFile', filePath),
    openBackupsFolder: () => ipcRenderer.invoke('backup:openBackupsFolder'),
  },
};

contextBridge.exposeInMainWorld('api', api);
