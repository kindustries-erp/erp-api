import { NotFoundException } from '@nestjs/common';
import { FileOwnerType } from '@/v2/core/platform/file-attachments';
import { FileAttachmentQueryService } from './file-attachment-query.service';

function fakeQb(result: [unknown[], number] = [[], 0]) {
  const qb: Record<string, jest.Mock> = {};
  for (const m of [
    'where',
    'andWhere',
    'orderBy',
    'addOrderBy',
    'skip',
    'take',
  ]) {
    qb[m] = jest.fn().mockReturnValue(qb);
  }
  qb.getManyAndCount = jest.fn().mockResolvedValue(result);
  return qb;
}

function setup(qb = fakeQb()) {
  const repo = {
    find: jest.fn().mockResolvedValue([]),
    findOne: jest.fn(),
    count: jest.fn().mockResolvedValue(3),
    createQueryBuilder: jest.fn().mockReturnValue(qb),
  };
  return { service: new FileAttachmentQueryService(repo as never), repo, qb };
}

describe('FileAttachmentQueryService', () => {
  it('listByOwner luôn khóa owner và chỉ lấy file chưa xóa', async () => {
    const { service, repo } = setup();
    await service.listByOwner(FileOwnerType.INVOICE, 'inv-1');
    expect(repo.find).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerType: 'INVOICE', ownerId: 'inv-1', isDeleted: false },
      }),
    );
  });

  it('listByOwner của hóa đơn đưa PDF lên đầu, giữ thứ tự trong từng nhóm', async () => {
    const { service, repo } = setup();
    const rows = [
      { id: 'zip', fileName: 'a.zip', mimeType: 'application/xml' },
      { id: 'pdf-moi', fileName: 'b.pdf', mimeType: 'application/pdf' },
      { id: 'anh', fileName: 'c.png', mimeType: 'image/png' },
      { id: 'pdf-cu', fileName: 'D.PDF', mimeType: null },
    ];
    repo.find.mockResolvedValue(rows);
    const invoice = await service.listByOwner(FileOwnerType.INVOICE, 'inv-1');
    expect(invoice.map((r) => r.id)).toEqual([
      'pdf-moi',
      'pdf-cu',
      'zip',
      'anh',
    ]);
    const other = await service.listByOwner(
      FileOwnerType.GARAGE_PROCUREMENT_REQUEST,
      'pr-1',
    );
    expect(other.map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it('getForOwner khóa cả id, owner, chưa xóa; không thấy thì 404', async () => {
    const { service, repo } = setup();
    repo.findOne.mockResolvedValue(null);
    await expect(
      service.getForOwner(FileOwnerType.INVOICE, 'inv-1', 'a1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.findOne).toHaveBeenCalledWith({
      where: {
        id: 'a1',
        ownerType: 'INVOICE',
        ownerId: 'inv-1',
        isDeleted: false,
      },
    });
  });

  it('getById tìm cả file đã xóa mềm', async () => {
    const { service, repo } = setup();
    repo.findOne.mockResolvedValue({ id: 'a1', isDeleted: true });
    await expect(service.getById('a1')).resolves.toMatchObject({ id: 'a1' });
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'a1' } });
  });

  it('findAll mặc định chỉ lấy chưa xóa, sắp xếp createdAt', async () => {
    const { service, qb } = setup();
    await service.findAll({ page: 1, pageSize: 20 });
    expect(qb.where).toHaveBeenCalledWith('f.isDeleted = :isDeleted', {
      isDeleted: false,
    });
    expect(qb.orderBy).toHaveBeenCalledWith('f.createdAt', 'DESC');
  });

  it('findAll deleted=only chỉ lấy đã xóa, sắp xếp deletedAt', async () => {
    const { service, qb } = setup();
    await service.findAll({ deleted: 'only' });
    expect(qb.where).toHaveBeenCalledWith('f.isDeleted = :isDeleted', {
      isDeleted: true,
    });
    expect(qb.orderBy).toHaveBeenCalledWith('f.deletedAt', 'DESC');
  });

  it('findAll áp bộ lọc owner, nhóm, nguồn và phân trang', async () => {
    const { service, qb } = setup(fakeQb([[{ id: 'x' }], 41]));
    const out = await service.findAll({
      ownerType: 'INVOICE',
      category: 'HOA_DON',
      origin: 'LEGACY',
      page: 3,
      pageSize: 10,
    });
    expect(qb.andWhere).toHaveBeenCalledWith('f.ownerType = :ownerType', {
      ownerType: 'INVOICE',
    });
    expect(qb.andWhere).toHaveBeenCalledWith('f.origin = :origin', {
      origin: 'LEGACY',
    });
    expect(qb.skip).toHaveBeenCalledWith(20);
    expect(qb.take).toHaveBeenCalledWith(10);
    expect(out).toMatchObject({ total: 41, page: 3, pageSize: 10 });
  });

  it('findColumnOptions với cột ngoài whitelist trả trang rỗng', async () => {
    const { service, repo } = setup();
    const out = await service.findColumnOptions(
      'fileKey',
      undefined,
      1,
      20,
      {},
    );
    expect(out.items).toEqual([]);
    expect(repo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('resolveUploaderNames tra cứu tên hoặc email từ usersRepo', async () => {
    const repo = { createQueryBuilder: jest.fn() };
    const usersRepo = {
      find: jest.fn().mockResolvedValue([
        { id: 'u1', fullName: 'Nguyễn Văn A', email: 'a@example.com' },
        { id: 'u2', fullName: '  ', email: 'b@example.com' },
      ]),
    };
    const service = new FileAttachmentQueryService(
      repo as never,
      usersRepo as never,
    );
    const map = await service.resolveUploaderNames(['u1', 'u2', null, 'u1']);
    expect(map.get('u1')).toBe('Nguyễn Văn A');
    expect(map.get('u2')).toBe('b@example.com');
    expect(map.size).toBe(2);
  });

  it('resolveOwnerLabels tra cứu nhãn hóa đơn và sự kiện lịch', async () => {
    const repo = { createQueryBuilder: jest.fn() };
    const dataSource = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          { id: 'inv-1', serial_no: 'C26T', invoice_no: '0001' },
        ])
        .mockResolvedValueOnce([{ id: 'evt-1', title: 'Họp giao ban' }]),
    };
    const service = new FileAttachmentQueryService(
      repo as never,
      undefined,
      dataSource as never,
    );
    const map = await service.resolveOwnerLabels([
      { ownerType: FileOwnerType.INVOICE, ownerId: 'inv-1' },
      { ownerType: FileOwnerType.CALENDAR_EVENT, ownerId: 'evt-1' },
    ]);
    expect(map.get('INVOICE:inv-1')).toBe('C26T-0001');
    expect(map.get('CALENDAR_EVENT:evt-1')).toBe('Họp giao ban');
  });

  it('findAll với search lọc đa trường chuẩn hóa không dấu và underscore (fileName, mimeType, uploader, ownerLabel)', async () => {
    const { service, qb } = setup();
    await service.findAll({ search: 'pdf;Hóa_đơn' });
    expect(qb.andWhere).toHaveBeenCalledTimes(1);
    const bracket = qb.andWhere.mock.calls[0][0];
    const sqb = { where: jest.fn(), orWhere: jest.fn() };
    bracket.whereFactory(sqb);
    expect(sqb.where).toHaveBeenCalledWith(expect.any(String), {
      global_search_0: '%pdf%',
    });
    expect(sqb.orWhere).toHaveBeenCalledWith(expect.any(String), {
      global_search_1: '%hoa don%',
    });
  });
});
