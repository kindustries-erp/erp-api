import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { CaseQuestionController } from './case-question.controller';

describe('CaseQuestionController', () => {
  it('yêu cầu quyền GARAGE READ và chuyển chi nhánh xuống service', async () => {
    const ask = jest.fn().mockResolvedValue({ type: 'NOT_FOUND' });
    const controller = new CaseQuestionController({ ask } as never);
    const dto = { question: '2612-0065' };

    await expect(controller.ask(dto, 'b-1')).resolves.toEqual({
      type: 'NOT_FOUND',
    });
    expect(ask).toHaveBeenCalledWith(dto, 'b-1');
    expect(Reflect.getMetadata(RBAC_PERMISSIONS_KEY, controller.ask)).toEqual([
      { resource: ErpResource.GARAGE, action: ErpAction.READ },
    ]);
  });
});
