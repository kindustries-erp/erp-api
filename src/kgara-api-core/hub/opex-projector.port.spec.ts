import { Logger } from '@nestjs/common';
import {
  GARAGE_OPEX_PROJECTOR,
  notifyOpexProjector,
} from './opex-projector.port';

describe('notifyOpexProjector', () => {
  const logger = { warn: jest.fn() } as unknown as Logger;
  beforeEach(() => jest.clearAllMocks());

  it('không có ModuleRef thì bỏ qua, không lỗi', async () => {
    const call = jest.fn();
    await notifyOpexProjector(undefined, logger, call);
    expect(call).not.toHaveBeenCalled();
  });

  it('gọi cổng đã đăng ký theo token, tìm lười (strict: false)', async () => {
    const projector = { projectIds: jest.fn().mockResolvedValue(undefined) };
    const get = jest.fn().mockReturnValue(projector);
    await notifyOpexProjector({ get } as never, logger, (p) =>
      p.projectIds(['c1']),
    );
    expect(get).toHaveBeenCalledWith(GARAGE_OPEX_PROJECTOR, {
      strict: false,
    });
    expect(projector.projectIds).toHaveBeenCalledWith(['c1']);
  });

  it('chưa đăng ký hoặc cổng ném lỗi thì chỉ ghi log, không ném', async () => {
    const missing = {
      get: () => {
        throw new Error('not found');
      },
    };
    await expect(
      notifyOpexProjector(missing as never, logger, async () => undefined),
    ).resolves.toBeUndefined();
    const failing = {
      get: () => ({ projectIds: () => Promise.reject(new Error('boom')) }),
    };
    await notifyOpexProjector(failing as never, logger, (p) =>
      p.projectIds(['c']),
    );
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });
});
