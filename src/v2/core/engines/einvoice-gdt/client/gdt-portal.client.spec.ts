import { detailEndpoints, GdtPortalClient } from './gdt-portal.client';
import type { GdtSession, GdtSessionPort } from './gdt-portal.types';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const session: GdtSession = { token: 'T1', cookies: 'c=1' };

describe('GdtPortalClient', () => {
  const fetchMock = jest.fn();
  const relogin = jest.fn();
  const sessions: GdtSessionPort = { relogin };
  let client: GdtPortalClient;

  beforeEach(() => {
    fetchMock.mockReset();
    relogin.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
    client = new GdtPortalClient(sessions, { pageDelayMs: () => 0 });
  });

  const searchOf = (call: unknown[]) =>
    new URL(String(call[0])).searchParams.get('search') ?? '';

  it('đi hết các trang theo `state` và gắn loại hóa đơn theo đường truy vấn', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ datas: [{ shdon: 1 }], total: 2, state: 'S2' }),
      )
      .mockResolvedValueOnce(json({ datas: [{ shdon: 2 }], total: 2 }));

    const result = await client.listInvoices({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
      windowDays: 9,
      session,
    });

    expect(result.rawItems.map((r) => r.shdon)).toEqual([1, 2]);
    expect(result.rawItems[0].__taxInvoiceType).toBe('STANDARD');
    expect(result.totalFromPortal).toBe(2);
    expect(result.pagesFetched).toBe(2);
    expect(result.failedSegments).toEqual([]);
    expect(
      new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('state'),
    ).toBe('S2');
    const headers = fetchMock.mock.calls[0][1].headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBe('Bearer T1');
    expect(headers.Cookie).toBe('c=1');
  });

  it('mua vào quét đủ 3 đường: query ttxly 5, 6 và máy tính tiền ttxly 8', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(json({ datas: [], total: 0 })),
    );
    await client.listInvoices({
      direction: 'IN',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
      windowDays: 9,
      session,
    });
    const calls = fetchMock.mock.calls.map((c) => [
      new URL(String(c[0])).pathname,
      searchOf(c).split(';').pop(),
    ]);
    expect(calls).toEqual([
      ['/api/query/invoices/purchase', 'ttxly==5'],
      ['/api/query/invoices/purchase', 'ttxly==6'],
      ['/api/sco-query/invoices/purchase', 'ttxly==8'],
    ]);
  });

  it('cổng trả 400 thì chia đôi cửa sổ và quét lại, bỏ dữ liệu dở của cửa sổ cũ', async () => {
    fetchMock.mockImplementation((url: string) => {
      const search = new URL(String(url)).searchParams.get('search') ?? '';
      return Promise.resolve(
        search.includes('tdlap=ge=01/12/2026') &&
          search.includes('le=02/12/2026')
          ? new Response('bad', { status: 400 })
          : json({ datas: [{ search }], total: 1 }),
      );
    });

    const result = await client.listInvoices({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-02',
      windowDays: 9,
      session,
    });

    expect(result.truncatedWindows).toBe(1);
    expect(result.rawItems).toHaveLength(2);
    expect(result.failedSegments).toEqual([]);
  });

  it('token hết hạn giữa chừng thì đăng nhập lại một lần và dùng phiên mới', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 401 }))
      .mockResolvedValueOnce(json({ datas: [{ shdon: 9 }], total: 1 }));
    relogin.mockResolvedValue({ token: 'T2' });

    const result = await client.listInvoices({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
      windowDays: 9,
      session,
    });

    expect(relogin).toHaveBeenCalledTimes(1);
    expect(result.session.token).toBe('T2');
    expect(
      (fetchMock.mock.calls[1][1].headers as Record<string, string>)
        .Authorization,
    ).toBe('Bearer T2');
    expect(result.rawItems).toHaveLength(1);
  });

  it('đăng nhập lại thất bại thì dừng lượt và ghi phần lỗi', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 403 }));
    relogin.mockResolvedValue(null);

    const result = await client.listInvoices({
      direction: 'OUT',
      dateFrom: '2026-12-01',
      dateTo: '2026-12-01',
      windowDays: 9,
      session,
    });

    expect(result.rawItems).toEqual([]);
    expect(result.failedSegments[0]).toContain('đăng nhập lại thất bại');
  });

  it('hóa đơn gốc chỉ hỏi khi trạng thái là 2 hoặc 3', async () => {
    const ref = {
      invoiceNo: '15',
      serialNo: 'C26TAA',
      sellerTaxCode: '0101',
      taxInvoiceType: 'STANDARD',
    };
    expect(
      await client.fetchRelative({ ...ref, taxInvoiceStatus: 1 }, session),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValueOnce(
      json({ shdgoc: ' 12 ', khhdgoc: 'C26TAA' }),
    );
    const relative = await client.fetchRelative(
      { ...ref, taxInvoiceStatus: 3 },
      session,
    );
    expect(relative).toEqual({
      shdgoc: '12',
      khhdgoc: 'C26TAA',
      khmshdgoc: null,
      lhdgoc: null,
      nbmst: '0101',
    });
    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe('/api/query/invoices/relative');
    expect(url.searchParams.get('shdon')).toBe('15');
  });

  it('chi tiết thử query rồi sco-query khi chưa biết loại hóa đơn', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(json({ tthai: 1 }));
    const detail = await client.fetchDetail(
      {
        invoiceNo: '1',
        serialNo: null,
        sellerTaxCode: null,
        taxInvoiceType: null,
      },
      session,
    );
    expect(detail).toEqual({ tthai: 1 });
    expect(
      fetchMock.mock.calls.map((c) => new URL(String(c[0])).pathname),
    ).toEqual(['/api/query/invoices/detail', '/api/sco-query/invoices/detail']);
  });

  it('detailEndpoints chọn endpoint theo loại hóa đơn', () => {
    expect(detailEndpoints('CASH_REGISTER')).toEqual(['sco-query']);
    expect(detailEndpoints('STANDARD')).toEqual(['query']);
    expect(detailEndpoints(null)).toEqual(['query', 'sco-query']);
  });
});
