import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SpreadsheetPersonalEntity } from '../entities';
import { SpreadsheetPersonalCommandService } from './spreadsheet-personal-command.service';

describe('SpreadsheetPersonalCommandService', () => {
  const setup = async () => {
    const repo = {
      create: jest.fn((v) => ({ id: 'new-id', ...v })),
      save: jest.fn(async (v) => ({
        id: 'new-id',
        createdAt: new Date(),
        updatedAt: new Date(),
        ...v,
      })),
      findOne: jest.fn(),
      delete: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SpreadsheetPersonalCommandService,
        {
          provide: getRepositoryToken(SpreadsheetPersonalEntity),
          useValue: repo,
        },
      ],
    }).compile();
    return {
      service: moduleRef.get(SpreadsheetPersonalCommandService),
      repo,
    };
  };

  it('creates a spreadsheet owned by userId', async () => {
    const { service, repo } = await setup();
    const res = await service.create(
      {
        title: 'Dự toán',
        sheets: [
          { id: 's1', name: 'Sheet1', rowCount: 50, colCount: 20, cells: {} },
        ],
      },
      'user-1',
    );
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: 'user-1', title: 'Dự toán' }),
    );
    expect(res.title).toBe('Dự toán');
  });

  it('forbids updating another user spreadsheet', async () => {
    const { service, repo } = await setup();
    repo.findOne.mockResolvedValue({
      id: 'id-1',
      createdBy: 'user-1',
      isDeleted: false,
    });
    await expect(
      service.update('id-1', { title: 'Hack' }, 'user-2'),
    ).rejects.toThrow(ForbiddenException);
  });

  describe('expectedUpdatedAt', () => {
    const stamp = new Date('2026-12-09T10:00:00.123Z');
    const owned = () => ({
      id: 'id-1',
      title: 'Cũ',
      createdBy: 'user-1',
      isDeleted: false,
      updatedAt: stamp,
    });

    it('saves when the stamp matches', async () => {
      const { service, repo } = await setup();
      repo.findOne.mockResolvedValue(owned());
      const res = await service.update(
        'id-1',
        { title: 'Mới', expectedUpdatedAt: stamp.toISOString() },
        'user-1',
      );
      expect(res.title).toBe('Mới');
      expect(repo.save).toHaveBeenCalled();
    });

    it('throws 409 when the server copy is newer', async () => {
      const { service, repo } = await setup();
      repo.findOne.mockResolvedValue(owned());
      await expect(
        service.update(
          'id-1',
          { title: 'Mới', expectedUpdatedAt: '2026-12-09T09:00:00.000Z' },
          'user-1',
        ),
      ).rejects.toThrow(ConflictException);
      expect(repo.save).not.toHaveBeenCalled();
    });

    it('overwrites as before when no stamp is sent', async () => {
      const { service, repo } = await setup();
      repo.findOne.mockResolvedValue(owned());
      const res = await service.update('id-1', { title: 'Mới' }, 'user-1');
      expect(res.title).toBe('Mới');
    });
  });

  it('prevents hardDelete if spreadsheet is not soft-deleted first', async () => {
    const { service, repo } = await setup();
    repo.findOne.mockResolvedValue({
      id: 'id-1',
      createdBy: 'user-1',
      isDeleted: false,
    });
    await expect(service.hardDelete('id-1', 'user-1')).rejects.toThrow(
      ConflictException,
    );
  });
});
