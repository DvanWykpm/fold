export type AppRoute =
  | 'overview'
  | 'activity'
  | 'invoices'
  | 'customers'
  | 'credit-notes'
  | 'bills'
  | 'suppliers'
  | 'expenses'
  | 'banking'
  | 'bank-rec'
  | 'chart-of-accounts'
  | 'journals'
  | 'general-ledger'
  | 'financial-periods'
  | 'report-trial-balance'
  | 'report-pnl'
  | 'report-balance-sheet'
  | 'report-cash-flow'
  | 'report-tax'
  | 'settings'
  | 'audit-log'
  | 'brand-lab'
  | 'marketing';

export type QuickCreateAction =
  | 'invoice'
  | 'bill'
  | 'expense'
  | 'customer'
  | 'supplier'
  | 'credit-note'
  | 'journal'
  | 'bank-import';

export const ROUTE_META: Record<AppRoute, { group: string; label: string; index: string }> = {
  overview: { group: 'Workspace', label: 'Dashboard', index: '01' },
  activity: { group: 'Workspace', label: 'Activity', index: '02' },
  invoices: { group: 'Sales', label: 'Invoices', index: '11' },
  customers: { group: 'Sales', label: 'Customers', index: '12' },
  'credit-notes': { group: 'Sales', label: 'Credit Notes', index: '13' },
  bills: { group: 'Purchases', label: 'Bills', index: '21' },
  suppliers: { group: 'Purchases', label: 'Suppliers', index: '22' },
  expenses: { group: 'Purchases', label: 'Expenses', index: '23' },
  banking: { group: 'Banking', label: 'Bank Accounts', index: '31' },
  'bank-rec': { group: 'Banking', label: 'Reconciliation', index: '32' },
  'chart-of-accounts': { group: 'Accounting', label: 'Chart of Accounts', index: '41' },
  journals: { group: 'Accounting', label: 'Journal Entries', index: '42' },
  'general-ledger': { group: 'Accounting', label: 'General Ledger', index: '43' },
  'financial-periods': { group: 'Accounting', label: 'Financial Periods', index: '44' },
  'report-trial-balance': { group: 'Reports', label: 'Trial Balance', index: '51' },
  'report-pnl': { group: 'Reports', label: 'Profit & Loss', index: '52' },
  'report-balance-sheet': { group: 'Reports', label: 'Balance Sheet', index: '53' },
  'report-cash-flow': { group: 'Reports', label: 'Cash Flow', index: '54' },
  'report-tax': { group: 'Reports', label: 'VAT / Tax Summary', index: '55' },
  settings: { group: 'System', label: 'Settings', index: '91' },
  'audit-log': { group: 'System', label: 'Audit Log', index: '92' },
  'brand-lab': { group: 'System', label: 'Brand Kit', index: '98' },
  marketing: { group: 'Showcase', label: 'Product Site', index: '99' },
};
