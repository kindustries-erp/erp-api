import { ForbiddenException, NotFoundException } from '@nestjs/common';

import { ErpResource } from '@/v2/core/platform/rbac';

import type {
  DocumentGraphReader,
  GraphNode,
} from '../contracts/document-graph.contract';
import { DocumentGraphService } from './document-graph.service';

const root: GraphNode = {
  id: 'r',
  docType: 'GARAGE_CASE',
  docNo: 'R-1',
  title: 'Gốc',
  amount: 1000,
};
const reader: DocumentGraphReader = {
  root: (id) => Promise.resolve(id === 'r' ? root : null),
  expand: (node) =>
    Promise.resolve(
      node.id === 'r'
        ? {
            nodes: [
              {
                id: 't',
                docType: 'BANK_TXN',
                docNo: 'GBC-1',
                title: 'Giấy báo có',
                date: '2026-12-19',
                amount: 400,
                partnerName: 'Khách A',
                metadata: { note: 'kín' },
              },
            ],
            edges: [
              {
                id: 'r-t',
                source: 'r',
                target: 't',
                relationType: 'NET_OFF',
                label: 'Thu: 400 ₫',
                amount: 400,
              },
            ],
          }
        : { nodes: [], edges: [] },
    ),
};

const setup = (granted: ErpResource[], branchIds?: string[]) => {
  const rbac = {
    getUserPermissions: jest.fn(() =>
      Promise.resolve(
        granted.map((resource) => ({
          resource,
          action: 'read',
          conditions: branchIds ? { branchIds } : null,
        })),
      ),
    ),
  };
  return { rbac, service: new DocumentGraphService(rbac as never) };
};

describe('DocumentGraphService', () => {
  it('đủ quyền thì trả nguyên chứng từ và tổng hợp số', async () => {
    const { service } = setup([ErpResource.CASH_STATEMENTS]);
    const graph = await service.build(reader, 'r', 'u1');
    expect(graph).toMatchObject({
      rootId: 'r',
      rootType: 'GARAGE_CASE',
      summary: {
        totalAmount: 1000,
        totalNetOffAmount: 400,
        matchRatio: 40,
        directCount: 1,
        transitiveCount: 0,
      },
    });
    expect(graph.nodes[1]).toMatchObject({ docNo: 'GBC-1', restricted: false });
  });

  it('thiếu quyền thì che chứng từ, tiền và nhãn trên cạnh; gốc giữ nguyên', async () => {
    const { service } = setup([]);
    const graph = await service.build(reader, 'r', 'u1');
    expect(graph.nodes[0]).toMatchObject({ docNo: 'R-1', isCurrent: true });
    expect(graph.nodes[1]).toMatchObject({
      docNo: '***',
      date: '2026-12',
      amount: null,
      partnerName: null,
      restricted: true,
      requiredResource: ErpResource.BANK_STATEMENTS,
      metadata: {},
    });
    expect(graph.edges[0]).toMatchObject({ label: null, amount: null });
    expect(graph.summary.totalNetOffAmount).toBe(0);
  });

  it('quyền giới hạn chi nhánh: chứng từ liên kết của chi nhánh khác bị che, cùng chi nhánh thì hiện', async () => {
    const { service } = setup([ErpResource.CASH_STATEMENTS], ['b-dt']);
    const branchesOf = jest.fn(() =>
      Promise.resolve(new Map([['t', ['b-pq']]])),
    );
    const other = await service.build({ ...reader, branchesOf }, 'r', 'u1');
    expect(branchesOf).toHaveBeenCalledWith([
      expect.objectContaining({ id: 't', docType: 'BANK_TXN' }),
    ]);
    expect(other.nodes[1]).toMatchObject({ docNo: '***', restricted: true });
    expect(other.edges[0]).toMatchObject({ label: null, amount: null });

    branchesOf.mockResolvedValueOnce(new Map([['t', ['b-dt']]]));
    const own = await service.build({ ...reader, branchesOf }, 'r', 'u1');
    expect(own.nodes[1]).toMatchObject({ docNo: 'GBC-1', restricted: false });

    // Bộ đọc không khai chi nhánh: không đoán, che luôn.
    const unknown = await service.build(reader, 'r', 'u1');
    expect(unknown.nodes[1]).toMatchObject({ restricted: true });
  });

  it('thiếu người dùng thì từ chối, không có gốc thì 404', async () => {
    const { service } = setup([]);
    await expect(service.build(reader, 'r', undefined)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(service.build(reader, 'x', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
