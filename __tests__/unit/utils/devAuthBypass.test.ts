import { describe, it, expect } from 'vitest';
import {
    isDevAuthBypassEnabled,
    isLoopbackHost,
    devBypassEmail,
    DEV_BYPASS_DEFAULT_EMAIL,
} from '@/lib/devAuthBypass';

describe('isDevAuthBypassEnabled', () => {
    it('is on only for next dev with the explicit opt-in flag', () => {
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'development', DEV_AUTH_BYPASS: 'true' })).toBe(true);
    });

    it('is never on in a production build, even with the flag set', () => {
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'production', DEV_AUTH_BYPASS: 'true' })).toBe(false);
    });

    it('is off in test runs and when the flag is missing or not exactly "true"', () => {
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'test', DEV_AUTH_BYPASS: 'true' })).toBe(false);
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'development' })).toBe(false);
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'development', DEV_AUTH_BYPASS: '1' })).toBe(false);
        expect(isDevAuthBypassEnabled({ NODE_ENV: 'development', DEV_AUTH_BYPASS: 'TRUE' })).toBe(false);
    });
});

describe('isLoopbackHost', () => {
    it.each(['localhost', 'localhost:3000', '127.0.0.1:3000', '[::1]:3000', '[::1]', 'LOCALHOST:3000'])(
        'accepts %s',
        (h) => expect(isLoopbackHost(h)).toBe(true),
    );

    it.each([
        undefined,
        null,
        '',
        'valuation.vercel.app',
        '192.168.1.20:3000',
        '0.0.0.0:3000',
        'localhost.evil.com',
        'evil.localhost',
        '127.0.0.1.nip.io',
    ])('rejects %s', (h) => expect(isLoopbackHost(h as any)).toBe(false));
});

describe('devBypassEmail', () => {
    it('defaults to a non-real address', () => {
        expect(devBypassEmail({})).toBe(DEV_BYPASS_DEFAULT_EMAIL);
        expect(devBypassEmail({ DEV_AUTH_EMAIL: '  ' })).toBe(DEV_BYPASS_DEFAULT_EMAIL);
    });

    it('can be overridden', () => {
        expect(devBypassEmail({ DEV_AUTH_EMAIL: 'someone@example.com' })).toBe('someone@example.com');
    });
});
