import 'reflect-metadata';
import { AppModule } from '@/app.module';
import { GARAGE_LEDGER_PROJECTOR } from '@/kgara-api-core/hub/ledger-projector.port';
import { CashflowGarageModule } from './cashflow-garage.module';
import { LegacyKgaraMirrorService } from './legacy/legacy-kgara-mirror.service';
import { LegacyProjectorService } from './legacy/legacy-projector.service';

/** Kiểm tra khai báo module (không dựng DB): đăng ký ở app.module, cổng projector cho V1. */
describe('CashflowGarageModule wiring', () => {
  const meta = (key: string, target: object): unknown[] =>
    Reflect.getMetadata(key, target) ?? [];

  it('app.module đăng ký CashflowGarageModule', () => {
    const imports = meta('imports', AppModule);
    expect(imports).toContain(CashflowGarageModule);
  });

  it('module có mirror + projector', () => {
    const providers = meta('providers', CashflowGarageModule);
    expect(providers).toContain(LegacyKgaraMirrorService);
    expect(providers).toContain(LegacyProjectorService);
  });

  it('cổng GARAGE_LEDGER_PROJECTOR trỏ tới LegacyProjectorService để V1 tìm lười', () => {
    const providers = meta('providers', CashflowGarageModule) as Array<{
      provide?: unknown;
      useExisting?: unknown;
    }>;
    expect(
      providers.find((p) => p?.provide === GARAGE_LEDGER_PROJECTOR),
    ).toMatchObject({ useExisting: LegacyProjectorService });
  });
});
