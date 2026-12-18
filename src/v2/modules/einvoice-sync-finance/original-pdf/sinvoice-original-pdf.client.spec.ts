import { SinvoiceOriginalPdfClient } from './sinvoice-original-pdf.client';

const PDF = Buffer.from('%PDF-1.7 test content');
const config = {
  supplierTaxCode: '0318334886-003',
  username: 'u',
  password: 'p',
  apiUrl: 'https://api.example/services/einvoiceapplication/api/',
  isActive: true,
};

describe('SinvoiceOriginalPdfClient', () => {
  const fetchMock = jest.fn();
  const findOne = jest.fn();
  const client = new SinvoiceOriginalPdfClient({ findOne } as any);

  beforeEach(() => {
    fetchMock.mockReset();
    findOne.mockReset().mockResolvedValue(config);
    (global as any).fetch = fetchMock;
    delete process.env.SINVOICE_TEMPLATE_CODE;
  });

  const req = {
    sellerTaxCode: '0318334886-003',
    serialNo: 'C26TGA',
    invoiceNo: '1853',
    xml: '<KHMSHDon>1</KHMSHDon>',
  };

  it('không phải HĐ của công ty thì handled=false, không gọi mạng', async () => {
    await expect(
      client.fetchPdf({ ...req, sellerTaxCode: '0100000000' }),
    ).resolves.toEqual({ handled: false });
    findOne.mockResolvedValue(null);
    await expect(client.fetchPdf(req)).resolves.toEqual({ handled: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gọi getInvoiceRepresentationFile đúng path, body và trả PDF', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({ errorCode: 200, fileToBytes: PDF.toString('base64') }),
    });
    const res = await client.fetchPdf(req);
    expect(res).toEqual({ handled: true, pdf: PDF });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.example/services/einvoiceapplication/api/InvoiceAPI/InvoiceUtilsWS/getInvoiceRepresentationFile',
    );
    expect(JSON.parse(init.body)).toEqual({
      supplierTaxCode: '0318334886-003',
      invoiceNo: 'C26TGA1853',
      templateCode: '1/001',
      fileType: 'PDF',
    });
    expect(init.headers.Authorization).toBe(
      `Basic ${Buffer.from('u:p').toString('base64')}`,
    );
  });

  it('S-Invoice báo lỗi hoặc mạng lỗi thì handled=true kèm lý do', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify({ data: 'TEMPLATE_CODE_REQUIRED' }),
    });
    const res = await client.fetchPdf(req);
    expect(res).toMatchObject({ handled: true });
    expect((res as any).error).toContain('TEMPLATE_CODE_REQUIRED');

    fetchMock.mockRejectedValueOnce(new Error('timeout'));
    const res2 = await client.fetchPdf(req);
    expect((res2 as any).error).toContain('timeout');
  });
});
