import { GoneException } from '@nestjs/common';
import {
  assertKgaraApiEnabled,
  isKgaraApiEnabled,
  KGARA_DISABLED_MESSAGE,
} from './kgara-availability.helper';

describe('kgara-availability.helper', () => {
  const original = process.env.KGARA_API_ENABLED;

  afterEach(() => {
    if (original === undefined) delete process.env.KGARA_API_ENABLED;
    else process.env.KGARA_API_ENABLED = original;
  });

  it.each([undefined, '', 'false', '1'])('tắt khi biến là %p', (value) => {
    if (value === undefined) delete process.env.KGARA_API_ENABLED;
    else process.env.KGARA_API_ENABLED = value;
    expect(isKgaraApiEnabled()).toBe(false);
    expect(() => assertKgaraApiEnabled()).toThrow(GoneException);
    expect(() => assertKgaraApiEnabled()).toThrow(KGARA_DISABLED_MESSAGE);
  });

  it('bật khi KGARA_API_ENABLED=true', () => {
    process.env.KGARA_API_ENABLED = 'true';
    expect(isKgaraApiEnabled()).toBe(true);
    expect(() => assertKgaraApiEnabled()).not.toThrow();
  });
});
