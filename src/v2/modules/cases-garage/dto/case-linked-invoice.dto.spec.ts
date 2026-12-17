import 'reflect-metadata';
import { ArgumentMetadata, ValidationPipe } from '@nestjs/common';
import { CreateCaseLinkedInvoicesDto } from './case-linked-invoice.dto';

/** Cùng cấu hình với ValidationPipe toàn cục. */
const pipe = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
const meta: ArgumentMetadata = {
  type: 'body',
  metatype: CreateCaseLinkedInvoicesDto,
};
const check = (body: unknown) => pipe.transform(body, meta);

const INVOICE_ID = '7f1c2d3e-4b5a-4c6d-8e9f-0a1b2c3d4e5f';

describe('CreateCaseLinkedInvoicesDto', () => {
  it('nhận body như hộp chọn hóa đơn gửi', async () => {
    await expect(
      check({ items: [{ invoiceId: INVOICE_ID, linkType: 'OUT' }] }),
    ).resolves.toMatchObject({
      items: [{ invoiceId: INVOICE_ID, linkType: 'OUT' }],
    });
  });

  it('cho phép bỏ trống linkType và ghi chú', async () => {
    await expect(
      check({ items: [{ invoiceId: INVOICE_ID }] }),
    ).resolves.toBeDefined();
    await expect(
      check({ items: [{ invoiceId: INVOICE_ID, linkType: 'IN', note: 'x' }] }),
    ).resolves.toBeDefined();
  });

  it.each([
    [{}],
    [{ items: [] }],
    [{ items: [{}] }],
    [{ items: [{ invoiceId: 'abc' }] }],
    [{ items: [{ invoiceId: INVOICE_ID, linkType: 'BOTH' }] }],
    [{ items: [{ invoiceId: INVOICE_ID, note: 'x'.repeat(501) }] }],
    [{ items: [{ invoiceId: INVOICE_ID, caseId: INVOICE_ID }] }],
    [{ items: Array.from({ length: 51 }, () => ({ invoiceId: INVOICE_ID })) }],
  ])('từ chối %p', async (body) => {
    await expect(check(body)).rejects.toThrow();
  });
});
