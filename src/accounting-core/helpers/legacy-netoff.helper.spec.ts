import { ConflictException } from '@nestjs/common';

import {
  LEGACY_NETOFF_DISABLED_MESSAGE,
  rejectLegacyNetoff,
} from './legacy-netoff.helper';

describe('rejectLegacyNetoff', () => {
  it('throws 409 with a message pointing to V2', () => {
    expect(() => rejectLegacyNetoff()).toThrow(ConflictException);
    expect(() => rejectLegacyNetoff()).toThrow(LEGACY_NETOFF_DISABLED_MESSAGE);
  });
});
