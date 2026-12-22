import { GoneException } from '@nestjs/common';
import { KgaraAccountKey } from '../enums/kgara-account.enum';
import {
  assertKgaraApiEnabled,
  enabledKgaraAccounts,
  isKgaraApiEnabled,
  KGARA_DISABLED_MESSAGE,
} from './kgara-availability.helper';

describe('kgara-availability.helper', () => {
  const original = {
    all: process.env.KGARA_API_ENABLED,
    accounts: process.env.KGARA_SYNC_ACCOUNTS,
  };
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };

  beforeEach(() => {
    delete process.env.KGARA_API_ENABLED;
    delete process.env.KGARA_SYNC_ACCOUNTS;
  });

  afterEach(() => {
    restore('KGARA_API_ENABLED', original.all);
    restore('KGARA_SYNC_ACCOUNTS', original.accounts);
  });

  it.each([undefined, '', 'false', '1'])('tắt khi biến là %p', (value) => {
    restore('KGARA_API_ENABLED', value);
    expect(isKgaraApiEnabled()).toBe(false);
    expect(isKgaraApiEnabled(KgaraAccountKey.MAIN)).toBe(false);
    expect(isKgaraApiEnabled(KgaraAccountKey.OJ)).toBe(false);
    expect(enabledKgaraAccounts()).toEqual([]);
    expect(() => assertKgaraApiEnabled()).toThrow(GoneException);
    expect(() => assertKgaraApiEnabled()).toThrow(KGARA_DISABLED_MESSAGE);
  });

  it('bật mọi tài khoản khi KGARA_API_ENABLED=true', () => {
    process.env.KGARA_API_ENABLED = 'true';
    expect(isKgaraApiEnabled()).toBe(true);
    expect(isKgaraApiEnabled(KgaraAccountKey.MAIN)).toBe(true);
    expect(enabledKgaraAccounts()).toEqual([
      KgaraAccountKey.MAIN,
      KgaraAccountKey.OJ,
    ]);
    expect(() => assertKgaraApiEnabled()).not.toThrow();
  });

  it('KGARA_SYNC_ACCOUNTS=OJ: chỉ bật OJ, MAIN và lệnh không chỉ tài khoản vẫn 410', () => {
    process.env.KGARA_SYNC_ACCOUNTS = ' oj , ';
    expect(enabledKgaraAccounts()).toEqual([KgaraAccountKey.OJ]);
    expect(isKgaraApiEnabled(KgaraAccountKey.OJ)).toBe(true);
    expect(isKgaraApiEnabled('oj')).toBe(true);
    expect(() => assertKgaraApiEnabled(KgaraAccountKey.OJ)).not.toThrow();
    expect(isKgaraApiEnabled(KgaraAccountKey.MAIN)).toBe(false);
    expect(() => assertKgaraApiEnabled(KgaraAccountKey.MAIN)).toThrow(
      GoneException,
    );
    expect(isKgaraApiEnabled()).toBe(false);
  });

  it('bỏ mã tài khoản lạ và trùng', () => {
    process.env.KGARA_SYNC_ACCOUNTS = 'OJ,XYZ,OJ';
    expect(enabledKgaraAccounts()).toEqual([KgaraAccountKey.OJ]);
  });
});
