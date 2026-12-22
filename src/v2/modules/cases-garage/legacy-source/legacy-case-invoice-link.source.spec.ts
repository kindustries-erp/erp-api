import {
  COPY_LINKS_SQL,
  copyCaseInvoiceLinks,
  SKIPPED_LINKS_SQL,
} from './legacy-case-invoice-link.source';

const setup = (ojHasInvoice: boolean, excludeFromDebt: boolean) => {
  let copiedOnce = false;
  const query = jest.fn((sql: string) => {
    if (sql === SKIPPED_LINKS_SQL) {
      return Promise.resolve([{ id: 'l9', reason: 'HOA_DON_KHONG_CO_O_V2' }]);
    }
    if (sql === COPY_LINKS_SQL) {
      copiedOnce = true;
      return Promise.resolve([
        { id: 'l1', caseId: 'c1' },
        { id: 'l2', caseId: 'c1' },
      ]);
    }
    if (sql.includes('case_code')) {
      return Promise.resolve([
        { id: 'c1', caseCode: 'GR-1', classification: 'OJ', excludeFromDebt },
      ]);
    }
    if (sql.startsWith('SELECT EXISTS')) {
      return Promise.resolve([{ has: ojHasInvoice }]);
    }
    return Promise.resolve([{ v1: 3, v2: copiedOnce ? 2 : 0 }]);
  });
  return { query };
};

describe('copyCaseInvoiceLinks', () => {
  it('báo số trước, sau, dòng đã chép và dòng bị loại kèm lý do', async () => {
    await expect(
      copyCaseInvoiceLinks(setup(true, false) as never),
    ).resolves.toMatchObject({
      v1: 3,
      before: 0,
      after: 2,
      skipped: [{ id: 'l9', reason: 'HOA_DON_KHONG_CO_O_V2' }],
      copied: [{ id: 'l1' }, { id: 'l2' }],
    });
  });

  it('dừng khi cờ công nợ của phiếu OJ phải đổi', async () => {
    await expect(
      copyCaseInvoiceLinks(setup(true, true) as never),
    ).rejects.toThrow('GR-1');
  });

  it('giữ id V1, chạy lại không trùng, chỉ lấy dòng hợp lệ', () => {
    expect(COPY_LINKS_SQL).toContain('SELECT s.id, s.case_id, s.invoice_id');
    expect(COPY_LINKS_SQL).toContain('s.reason IS NULL');
    expect(COPY_LINKS_SQL).toContain('ON CONFLICT DO NOTHING');
  });
});
