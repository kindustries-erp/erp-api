import 'reflect-metadata';
import { AppModule } from '@/app.module';
import { CASE_DEBTS_REFRESHER } from '../cases-garage/ports/case-debts-refresher.port';
import { CashflowGarageModule } from './cashflow-garage.module';
import { GarageCaseDebtsRefresherService } from './services/garage-case-debts-refresher.service';

/** Kiểm tra khai báo module (không dựng DB): đăng ký ở app.module, cổng dựng lại sổ nợ, không phụ thuộc lõi V1. */
describe('CashflowGarageModule wiring', () => {
  const meta = (key: string, target: object): unknown[] =>
    Reflect.getMetadata(key, target) ?? [];

  it('app.module đăng ký CashflowGarageModule', () => {
    const imports = meta('imports', AppModule);
    expect(imports).toContain(CashflowGarageModule);
  });

  it('không import module lõi V1', () => {
    const names = meta('imports', CashflowGarageModule).map(
      (m) => (m as { name?: string; module?: { name: string } }).name,
    );
    expect(names).not.toContain('KgaraApiCoreModule');
  });

  it('cổng dựng lại sổ nợ cho cases-garage trỏ tới service V2', () => {
    const providers = meta('providers', CashflowGarageModule) as Array<{
      provide?: unknown;
      useExisting?: unknown;
    }>;
    expect(
      providers.find((p) => p?.provide === CASE_DEBTS_REFRESHER),
    ).toMatchObject({ useExisting: GarageCaseDebtsRefresherService });
  });
});
