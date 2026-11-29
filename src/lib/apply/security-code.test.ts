import { describe, expect, it } from 'vitest';
import { extractSecurityCode } from './security-code';

describe('extractSecurityCode', () => {
  it('reads Greenhouse codes', () => {
    expect(
      extractSecurityCode(
        'Security code for your application to Celonis',
        '<p>Copy and paste this code into the security code field on your application: <b>Ab3dE9fG</b></p>',
      ),
    ).toBe('Ab3dE9fG');
  });
  it('reads a generic verification code', () => {
    expect(extractSecurityCode('Your verification code', 'Your verification code is 482913. It expires soon.')).toBe(
      '482913',
    );
  });
  it('ignores mail without a code', () => {
    expect(extractSecurityCode('Thanks for applying', 'We received your application code of conduct')).toBeNull();
  });
});
