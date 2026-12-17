import { readFileSync } from 'fs';
import { join } from 'path';

const SRC = join(__dirname, '../..');

/** Route ghi cấn trừ / nhập sao kê của V1: phải gọi rejectLegacyNetoff() và không chạm service. */
const FROZEN: { file: string; method: string }[] = [
  {
    file: 'erp-invoices-core/erp-invoices-core.controller.ts',
    method: 'linkVouchers',
  },
  {
    file: 'erp-invoices-core/erp-invoices-core.controller.ts',
    method: 'removeVoucherLink',
  },
  {
    file: 'erp-invoices-core/controllers/invoice-debts.controller.ts',
    method: 'allocateNetOff',
  },
  {
    file: 'bank-transactions-core/bank-transactions-core.controller.ts',
    method: 'linkInvoice',
  },
  {
    file: 'bank-transactions-core/bank-transactions-core.controller.ts',
    method: 'removeInvoice',
  },
  {
    file: 'bank-transactions-core/bank-transactions-core.controller.ts',
    method: 'importFiles',
  },
];

describe('đóng băng route ghi cấn trừ V1', () => {
  it.each(FROZEN)('$method ($file) trả 409', ({ file, method }) => {
    const text = readFileSync(join(SRC, file), 'utf8');
    const match = new RegExp(`\\b${method}\\(\\)\\s*\\{([^}]*)\\}`).exec(text);
    expect(match).not.toBeNull();
    expect(match![1].trim()).toBe('rejectLegacyNetoff();');
  });
});
