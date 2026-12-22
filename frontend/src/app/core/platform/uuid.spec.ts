import { randomUuid } from './uuid';

const UUID_V4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

describe('randomUuid', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gera UUID v4 com e sem crypto.randomUUID', () => {
    expect(randomUuid()).toMatch(UUID_V4);
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array<ArrayBuffer>) => real.getRandomValues(bytes),
    });
    expect(randomUuid()).toMatch(UUID_V4);
  });
});
