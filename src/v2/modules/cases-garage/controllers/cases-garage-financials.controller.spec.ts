import { ParseUUIDPipe } from '@nestjs/common';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CasesGarageFinancialsController } from './cases-garage-financials.controller';

const ROUTES = [
  'summary',
  'settlements',
  'grossProfit',
  'linkedInvoices',
  'traceabilityGraph',
] as const;

describe('CasesGarageFinancialsController', () => {
  it('mọi endpoint yêu cầu GARAGE:READ và `:id` là UUID', () => {
    const proto = CasesGarageFinancialsController.prototype;
    for (const name of ROUTES) {
      expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, proto[name])).toEqual([
        { resource: ErpResource.GARAGE, action: ErpAction.READ },
      ]);
      const args = Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        CasesGarageFinancialsController,
        name,
      ) as Record<string, { data?: string; pipes: unknown[] }>;
      const idArg = Object.values(args).find((a) => a.data === 'id');
      expect(idArg?.pipes[0]).toBeInstanceOf(ParseUUIDPipe);
    }
  });

  it('chuyển chi nhánh và id xuống service', async () => {
    const service = {
      summary: jest.fn(),
      settlements: jest.fn(),
      grossProfit: jest.fn(),
    };
    const controller = new CasesGarageFinancialsController(
      service as never,
      {} as never,
    );
    await controller.summary('c1', 'b1');
    await controller.settlements('c1', undefined);
    await controller.grossProfit('c1', 'b2');
    expect(service.grossProfit).toHaveBeenCalledWith('b2', 'c1');
    expect(service.summary).toHaveBeenCalledWith('b1', 'c1');
    expect(service.settlements).toHaveBeenCalledWith(undefined, 'c1');
  });

  it('chứng từ liên kết: chuyển chi nhánh, id và user id từ JWT', async () => {
    const documents = {
      linkedInvoices: jest.fn(),
      traceabilityGraph: jest.fn(),
    };
    const controller = new CasesGarageFinancialsController(
      {} as never,
      documents as never,
    );
    await controller.linkedInvoices('c1', 'b1');
    await controller.traceabilityGraph('c1', 'b1', { user: { sub: 'u1' } });
    expect(documents.linkedInvoices).toHaveBeenCalledWith('b1', 'c1');
    expect(documents.traceabilityGraph).toHaveBeenCalledWith('b1', 'c1', 'u1');
  });
});
