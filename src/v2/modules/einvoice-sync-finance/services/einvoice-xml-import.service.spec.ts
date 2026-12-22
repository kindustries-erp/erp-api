import { XmlParseError } from '@/v2/core/engines/einvoice-gdt';

import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import { EinvoiceXmlImportService } from './einvoice-xml-import.service';

jest.mock('@/v2/core/engines/einvoice-gdt', () => {
  const actual = jest.requireActual('@/v2/core/engines/einvoice-gdt');
  return { ...actual, parseVietnamInvoiceXml: jest.fn() };
});

const { parseVietnamInvoiceXml } = jest.requireMock(
  '@/v2/core/engines/einvoice-gdt',
);

const parsed = (invoiceNo: string, extra: Record<string, unknown> = {}) => ({
  invoiceNo,
  serialNo: 'C26TAA',
  invoiceDate: '2026-12-10',
  sellerName: 'Công ty A',
  sellerTaxCode: '0101',
  buyerName: 'Công ty B',
  buyerTaxCode: '0202',
  description: 'Dầu nhớt',
  preVatAmount: 100,
  vatRate: 8,
  vatAmount: 8,
  discountAmount: 0,
  totalAmount: 108,
  rawSource: 'TT78',
  items: [],
  ...extra,
});

function setup() {
  const xmlStore = {
    findForXml: jest.fn(async () => null),
    upsertFromXml: jest.fn(async (payload: any) => ({
      id: `id-${payload.header.invoiceNo}`,
      created: true,
      changed: true,
      invoice: { invoiceNo: payload.header.invoiceNo, serialNo: 'C26TAA' },
    })),
    findForOrphanPdf: jest.fn(async () => null),
    attachPdf: jest.fn(async () => true),
  };
  const store = { linkOriginal: jest.fn(async () => null) };
  const r2 = {
    uploadBuffer: jest.fn(async () => undefined),
    deleteObject: jest.fn(async () => undefined),
  };
  const progress = new EinvoiceSyncProgress();
  const events: any[] = [];
  progress.progress$.subscribe((e) => events.push(e));
  const hooks = { run: jest.fn(async () => []) };
  const registrar = { registerInvoiceFile: jest.fn(async () => true) };
  const service = new EinvoiceXmlImportService(
    xmlStore as any,
    store as any,
    r2 as any,
    progress,
    hooks as any,
    registrar as any,
  );
  return { service, xmlStore, store, r2, events, hooks, registrar };
}

const file = (filename: string, body = '<x/>') => ({
  filename,
  buffer: Buffer.from(body),
});

describe('EinvoiceXmlImportService', () => {
  beforeEach(() => parseVietnamInvoiceXml.mockReset());

  it('tạo mới: lưu XML + PDF cùng tên, đăng ký file, chạy hook xml, mọi sự kiện cùng runId', async () => {
    const { service, xmlStore, r2, events, hooks, registrar } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));

    const res = await service.importFiles(
      [file('HD_1847.xml'), file('hd_1847.pdf', '%PDF')],
      'IN',
      { runId: 'run-1', userId: 'u1' },
    );

    expect(res).toMatchObject({
      runId: 'run-1',
      direction: 'IN',
      total: 2,
      created: 1,
      skipped: [],
      errors: [],
      pdfOrphans: [],
    });
    expect(res.pdfAttached).toEqual([
      expect.objectContaining({
        filename: 'hd_1847.pdf',
        invoiceId: 'id-1847',
      }),
    ]);
    expect(r2.uploadBuffer).toHaveBeenCalledTimes(2);
    const files = (xmlStore.upsertFromXml.mock.calls[0] as any[])[1];
    expect(files.xmlFileKey).toMatch(/\.xml$/);
    expect(files.pdfFileKey).toMatch(/_0_hd_1847\.pdf$/);
    expect(registrar.registerInvoiceFile).toHaveBeenCalledTimes(2);
    expect(hooks.run).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'xml', invoiceIds: ['id-1847'] }),
    );
    expect(events.every((e) => e.runId === 'run-1')).toBe(true);
    expect(events.at(-1)).toMatchObject({
      stage: 'done',
      level: 'success',
      completed: true,
    });
    expect(
      events.some(
        (e) =>
          e.stage === 'store' &&
          e.level === 'success' &&
          e.invoiceId === 'id-1847',
      ),
    ).toBe(true);
  });

  it('đã có đủ XML: không tải lại, tính là bỏ qua, không chạy hook', async () => {
    const { service, xmlStore, r2, hooks } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));
    xmlStore.findForXml.mockResolvedValue({
      xmlFileKey: 'k',
      pdfFileKey: 'p',
    } as any);
    xmlStore.upsertFromXml.mockResolvedValue({
      id: 'old',
      created: false,
      changed: false,
      invoice: { invoiceNo: '1847' },
    } as any);

    const res = await service.importFiles([file('a.xml')], 'IN');

    expect(r2.uploadBuffer).not.toHaveBeenCalled();
    expect(res.created).toBe(0);
    expect(res.skipped).toEqual([
      expect.objectContaining({ invoiceNo: '1847', reason: 'DUPLICATE' }),
    ]);
    expect(hooks.run).not.toHaveBeenCalled();
  });

  it('XML lỗi: ghi lỗi từng file, các file khác vẫn chạy; kết thúc mức warn', async () => {
    const { service, events } = setup();
    parseVietnamInvoiceXml
      .mockImplementationOnce(() => {
        throw new XmlParseError('Không đọc được XML');
      })
      .mockReturnValueOnce(parsed('2'));

    const res = await service.importFiles(
      [file('bad.xml'), file('good.xml')],
      'OUT',
    );

    expect(res.errors).toEqual([
      { filename: 'bad.xml', reason: 'Không đọc được XML' },
    ]);
    expect(res.created).toBe(1);
    expect(events.some((e) => e.level === 'error')).toBe(true);
    expect(events.at(-1)).toMatchObject({ stage: 'done', level: 'warn' });
  });

  it('HĐ thay thế: liên kết HĐ gốc qua store, báo dòng related', async () => {
    const { service, store, events } = setup();
    parseVietnamInvoiceXml.mockReturnValue(
      parsed('5', {
        relatedNote: 'Thay thế cho hóa đơn số 4',
        relatedInvoiceNo: '4',
        relatedSerialNo: 'C26TAA',
      }),
    );
    store.linkOriginal.mockResolvedValue({ taxInvoiceStatus: 4 } as any);

    await service.importFiles([file('5.xml')], 'IN');

    expect(store.linkOriginal).toHaveBeenCalledWith('id-5', {
      shdgoc: '4',
      khhdgoc: 'C26TAA',
      nbmst: '0101',
    });
    expect(
      events.some((e) => e.stage === 'related' && e.level === 'success'),
    ).toBe(true);
  });

  it('PDF lẻ: gắn vào hóa đơn tìm được, không tìm được thì vào pdfOrphans', async () => {
    const { service, xmlStore, registrar } = setup();
    xmlStore.findForOrphanPdf
      .mockResolvedValueOnce({
        id: 'inv-9',
        invoiceNo: '9',
        serialNo: null,
        sellerName: null,
        totalAmount: '1',
      } as any)
      .mockResolvedValueOnce(null);
    xmlStore.attachPdf.mockResolvedValue(false);

    const res = await service.importFiles(
      [file('9.pdf', '%PDF'), file('x.pdf', '%PDF')],
      'IN',
    );

    expect(res.pdfAttached).toEqual([
      expect.objectContaining({ invoiceId: 'inv-9', filename: '9.pdf' }),
    ]);
    expect(res.pdfOrphans).toEqual([
      { filename: 'x.pdf', reason: 'Không tìm thấy hóa đơn khớp' },
    ]);
    expect(registrar.registerInvoiceFile).toHaveBeenCalledWith(
      expect.objectContaining({ invoiceId: 'inv-9', column: 'pdf_files' }),
    );
  });

  it('PDF kèm XML nhưng HĐ đã có PDF: ghi vào pdfSkipped, không upload PDF', async () => {
    const { service, xmlStore, r2 } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));
    xmlStore.findForXml.mockResolvedValue({
      xmlFileKey: null,
      pdfFileKey: 'old.pdf',
    } as any);
    xmlStore.upsertFromXml.mockResolvedValue({
      id: 'old',
      created: false,
      changed: true,
      invoice: { invoiceNo: '1847' },
    } as any);

    const res = await service.importFiles(
      [file('HD_1847.xml'), file('HD_1847.pdf', '%PDF')],
      'IN',
    );

    expect(res.pdfSkipped).toEqual([
      {
        filename: 'HD_1847.pdf',
        invoiceNo: '1847',
        invoiceId: 'old',
        reason: 'HAS_PDF',
      },
    ]);
    expect(r2.uploadBuffer).toHaveBeenCalledTimes(1);
    expect(res.pdfAttached).toEqual([]);
  });

  it('transaction lỗi: xóa file vừa upload lên R2, ghi lỗi file đó', async () => {
    const { service, xmlStore, r2 } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));
    xmlStore.upsertFromXml.mockRejectedValue(new Error('deadlock'));

    const res = await service.importFiles(
      [file('HD_1847.xml'), file('HD_1847.pdf', '%PDF')],
      'IN',
    );

    const uploaded = r2.uploadBuffer.mock.calls.map((c: any[]) => c[0]);
    expect(uploaded).toHaveLength(2);
    expect(r2.deleteObject.mock.calls.map((c: any[]) => c[0])).toEqual(
      uploaded,
    );
    expect(res.errors).toEqual([
      { filename: 'HD_1847.xml', reason: 'Lỗi hệ thống: deadlock' },
    ]);
  });

  it('một PDF lẻ lỗi không làm hỏng lượt: file đó vào pdfOrphans, file khác vẫn gắn, hook và dòng kết thúc vẫn chạy', async () => {
    const { service, xmlStore, events, hooks } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));
    xmlStore.findForOrphanPdf
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ id: 'inv-2', invoiceNo: '2' } as any);

    const res = await service.importFiles(
      [file('HD_1847.xml'), file('a_1.pdf', '%PDF'), file('b_2.pdf', '%PDF')],
      'IN',
      { runId: 'run-9' },
    );

    expect(res.pdfOrphans).toEqual([
      { filename: 'a_1.pdf', reason: 'Lỗi hệ thống: db down' },
    ]);
    expect(res.pdfAttached).toEqual([
      expect.objectContaining({ filename: 'b_2.pdf', invoiceId: 'inv-2' }),
    ]);
    expect(hooks.run).toHaveBeenCalledWith(
      expect.objectContaining({ trigger: 'xml', runId: 'run-9' }),
    );
    expect(events.at(-1)).toMatchObject({ stage: 'done', level: 'warn' });
  });

  it('hook lỗi vẫn phát dòng kết thúc', async () => {
    const { service, hooks, events } = setup();
    parseVietnamInvoiceXml.mockReturnValue(parsed('1847'));
    hooks.run.mockRejectedValue(new Error('hook boom'));

    await service.importFiles([file('HD_1847.xml')], 'IN');

    expect(events.some((e) => e.stage === 'hooks' && e.level === 'warn')).toBe(
      true,
    );
    expect(events.at(-1)).toMatchObject({ stage: 'done', completed: true });
  });
});
