import { describe, expect, it } from 'vitest';
import { csvCell, csvRow } from '../src/lib/csv';
import {
  generateRecoveryCode,
  generateRecoveryCodes,
  looksLikeRecoveryCode,
  normalizeRecoveryCode,
} from '../src/lib/recovery-codes';
import { decryptSecret, encryptSecret, hashRecoveryCode } from '../src/lib/secret-box';
import {
  base32Decode,
  base32Encode,
  generateTotpSecret,
  otpauthUri,
  totpAt,
  totpStep,
  verifyTotp,
} from '../src/lib/totp';
import { describeUserAgent } from '../src/lib/user-agent';

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890". The RFC lists 8 digits; the last 6 are ours.
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('base32', () => {
  it('matches the known encoding and round-trips', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890');
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Encode(base32Decode(secret))).toBe(secret);
  });

  it('rejects characters outside the alphabet', () => {
    expect(() => base32Decode('abc1')).toThrow();
  });
});

describe('TOTP', () => {
  it('produces the RFC 6238 test codes', () => {
    expect(totpAt(RFC_SECRET, 59_000)).toBe('287082');
    expect(totpAt(RFC_SECRET, 1_111_111_109_000)).toBe('081804');
    expect(totpAt(RFC_SECRET, 20_000_000_000_000)).toBe('353130');
  });

  const at = 1_700_000_000_000;
  const step = totpStep(at);
  const check = (offsetSteps: number, lastUsedStep: number | null = null, nowMs = at) =>
    verifyTotp({
      secret: RFC_SECRET,
      code: totpAt(RFC_SECRET, at + offsetSteps * 30_000),
      nowMs,
      lastUsedStep,
    });

  it('accepts the current step and one step either side, and nothing further', () => {
    expect(check(0)).toEqual({ valid: true, step });
    expect(check(-1)).toEqual({ valid: true, step: step - 1 });
    expect(check(1)).toEqual({ valid: true, step: step + 1 });
    expect(check(-2)).toEqual({ valid: false, reason: 'invalid' });
    expect(check(2)).toEqual({ valid: false, reason: 'invalid' });
  });

  it('widens or narrows the window on request', () => {
    const code = totpAt(RFC_SECRET, at - 60_000);
    const base = { secret: RFC_SECRET, code, nowMs: at, lastUsedStep: null };
    expect(verifyTotp({ ...base, window: 2 }).valid).toBe(true);
    expect(verifyTotp({ ...base, window: 0 }).valid).toBe(false);
  });

  it('refuses a step that was already used (replay), and any older one', () => {
    expect(check(0, step)).toEqual({ valid: false, reason: 'replayed' });
    expect(check(-1, step)).toEqual({ valid: false, reason: 'replayed' });
    expect(check(0, step + 1)).toEqual({ valid: false, reason: 'replayed' });
    expect(check(1, step)).toEqual({ valid: true, step: step + 1 });
    expect(check(0, step - 1)).toEqual({ valid: true, step });
  });

  it('refuses malformed codes without throwing', () => {
    for (const code of ['', '12345', '1234567', 'abcdef', '12 34 5x']) {
      expect(verifyTotp({ secret: RFC_SECRET, code, nowMs: at, lastUsedStep: null }).valid).toBe(
        false,
      );
    }
  });

  it('ignores spaces typed into a code', () => {
    const code = totpAt(RFC_SECRET, at);
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    expect(verifyTotp({ secret: RFC_SECRET, code: spaced, nowMs: at, lastUsedStep: null }).valid).toBe(
      true,
    );
  });

  it('builds an otpauth link for authenticator apps', () => {
    const uri = new URL(otpauthUri({ secret: RFC_SECRET, issuer: 'Workhuddle', accountName: 'a@b.co' }));
    expect(uri.protocol).toBe('otpauth:');
    expect(uri.host).toBe('totp');
    expect(decodeURIComponent(uri.pathname)).toBe('/Workhuddle:a@b.co');
    expect(uri.searchParams.get('secret')).toBe(RFC_SECRET);
    expect(uri.searchParams.get('digits')).toBe('6');
    expect(uri.searchParams.get('period')).toBe('30');
  });
});

describe('secret box', () => {
  it('round-trips and never stores the plain text', () => {
    const stored = encryptSecret('JBSWY3DPEHPK3PXP', 'user-1');
    expect(stored.startsWith('v1.')).toBe(true);
    expect(stored).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(stored, 'user-1')).toBe('JBSWY3DPEHPK3PXP');
  });

  it('uses a new nonce every time', () => {
    expect(encryptSecret('same', 'u')).not.toBe(encryptSecret('same', 'u'));
  });

  it('refuses to decrypt for another person or after tampering', () => {
    const stored = encryptSecret('JBSWY3DPEHPK3PXP', 'user-1');
    expect(() => decryptSecret(stored, 'user-2')).toThrow();
    const parts = stored.split('.');
    parts[3] = `${parts[3]![0] === 'A' ? 'B' : 'A'}${parts[3]!.slice(1)}`;
    expect(() => decryptSecret(parts.join('.'), 'user-1')).toThrow();
    expect(() => decryptSecret('garbage', 'user-1')).toThrow();
  });

  it('hashes recovery codes the same way every time, but not as a bare SHA-256', () => {
    const hash = hashRecoveryCode('abcde23456');
    expect(hash).toBe(hashRecoveryCode('abcde23456'));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(hashRecoveryCode('abcde23457'));
  });
});

describe('recovery codes', () => {
  it('are ten distinct codes in xxxxx-xxxxx form', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(generateRecoveryCode()).not.toMatch(/[01ilo]/);
  });

  it('normalise case, dashes and spaces', () => {
    expect(normalizeRecoveryCode(' ABCDE-23456 ')).toBe('abcde23456');
    expect(looksLikeRecoveryCode('abcde23456')).toBe(true);
    expect(looksLikeRecoveryCode('abcde2345')).toBe(false);
    expect(looksLikeRecoveryCode('123456')).toBe(false);
  });
});

describe('csvCell', () => {
  it('defuses anything a spreadsheet would run as a formula', () => {
    for (const text of ['=1+1', '+1', '-1', '@SUM(A1)', '=HYPERLINK("http://x","y")', '\t=1', '\r=1']) {
      const cell = csvCell(text);
      expect(cell.replace(/^"/, '').startsWith("'")).toBe(true);
    }
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('@a')).toBe("'@a");
  });

  it('leaves ordinary text alone, even with = inside', () => {
    expect(csvCell('Ada Lovelace')).toBe('Ada Lovelace');
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell('2027-05-31T10:00:00.000Z')).toBe('2027-05-31T10:00:00.000Z');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
    expect(csvCell(42)).toBe('42');
  });

  it('quotes commas, quotes and line breaks, and still defuses formulas inside quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('=A1,B1')).toBe('"\'=A1,B1"');
  });

  it('joins a row with CRLF', () => {
    expect(csvRow(['a', '=b', 'c,d'])).toBe("a,'=b,\"c,d\"\r\n");
  });
});

describe('describeUserAgent', () => {
  const chromeWin =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
  it('names the browser and the system', () => {
    expect(describeUserAgent(chromeWin)).toBe('Chrome on Windows');
    expect(
      describeUserAgent(`${chromeWin} Edg/126.0`),
    ).toBe('Edge on Windows');
    expect(
      describeUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
    expect(
      describeUserAgent('Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0'),
    ).toBe('Firefox on Linux');
  });

  it('copes with nothing and with nonsense', () => {
    expect(describeUserAgent(null)).toBe('Unknown device');
    expect(describeUserAgent('')).toBe('Unknown device');
    expect(describeUserAgent('???')).toBe('Unknown device');
  });
});
