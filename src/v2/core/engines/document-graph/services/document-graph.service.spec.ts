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

const setup = (granted: ErpResource[]) => {
  const rbac = {
    hasAnyPermission: jest.fn(
      (_user: string, required: Array<{ resource: ErpResource }>) =>
        Promise.resolve(required.some((r) => granted.includes(r.resource))),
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
