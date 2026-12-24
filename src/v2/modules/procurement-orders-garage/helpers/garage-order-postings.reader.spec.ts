import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { readGarageOrderPostings } from './garage-order-postings.reader';

const manager = (order: unknown[], rows: unknown[]) =>
  ({
    query: jest.fn(async (sql: string) =>
      sql.includes('WITH docs') ? rows : order,
    ),
  }) as unknown as EntityManager;

describe('readGarageOrderPostings', () => {
  it('đơn không tồn tại: 404', async () => {
    await expect(
      readGarageOrderPostings(manager([], []), 'o1'),
    ).rejects.toThrow(NotFoundException);
  });

  it('mỗi chứng từ một dòng kèm bút toán mới nhất; chưa phát sinh thì entry null', async () => {
    const rows = await readGarageOrderPostings(
      manager(
        [{ id: 'o1' }],
        [
          {
            step: 'ACCEPTANCE',
            document_id: 'a1',
            document_no: 'PO-1',
            document_date: '2026-12-23',
            amount: '1000000.00',
            entry_id: 'j1',
            entry_no: 'JE-1',
            entry_status: 'PENDING',
            entry_amount: '1000000.00',
          },
          {
            step: 'RECEIPT',
            document_id: 'r1',
            document_no: 'PN-1',
            document_date: '2026-12-23',
            amount: '50.00',
            entry_id: null,
            entry_no: null,
            entry_status: null,
            entry_amount: null,
          },
        ],
      ),
      'o1',
    );
    expect(rows).toEqual([
      {
        step: 'ACCEPTANCE',
        documentId: 'a1',
        documentNo: 'PO-1',
        documentDate: '2026-12-23',
        amount: 1000000,
        entry: {
          id: 'j1',
          entryNo: 'JE-1',
          status: 'PENDING',
          totalAmount: 1000000,
        },
      },
      {
        step: 'RECEIPT',
        documentId: 'r1',
        documentNo: 'PN-1',
        documentDate: '2026-12-23',
        amount: 50,
        entry: null,
      },
    ]);
  });
});
