import { describe, expect, it } from 'vitest';
import { expiryFromDays, keyState, scopesFor } from './model';
import { endpointsOf } from './reference';

const now = new Date('2026-12-26T10:00:00Z');

describe('API keys', () => {
  it('offers write scopes only to people who manage integrations', () => {
    expect(scopesFor(true)).toContain('issues:write');
    expect(scopesFor(false)).toEqual(['issues:read', 'projects:read', 'members:read']);
  });

  it('turns an expiry choice into a time, or none', () => {
    expect(expiryFromDays('', now)).toBeNull();
    expect(expiryFromDays('30', now)).toBe('2027-01-25T10:00:00.000Z');
  });

  it('says whether a key still works', () => {
    expect(keyState({ revokedAt: null, expiresAt: null }, now)).toBe('active');
    expect(keyState({ revokedAt: null, expiresAt: now.toISOString() }, now)).toBe('expired');
    expect(keyState({ revokedAt: now.toISOString(), expiresAt: null }, now)).toBe('revoked');
  });
});

describe('reference page', () => {
  it('lists each operation with its scope and fields', () => {
    const [endpoint] = endpointsOf({
      info: { title: 'API', version: '1' },
      paths: {
        '/issues/{ref}/comments': {
          post: {
            summary: 'Add a comment',
            description: 'Scope: comments:write',
            parameters: [{ name: 'ref', in: 'path' }],
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    properties: { text: { type: 'string' }, parentId: { type: 'string' } },
                    required: ['text'],
                  },
                },
              },
            },
          },
        },
      },
    });
    expect(endpoint).toMatchObject({ method: 'POST', scope: 'comments:write' });
    expect(endpoint!.fields.map((f) => [f.name, f.where, f.required])).toEqual([
      ['ref', 'path', true],
      ['text', 'body', true],
      ['parentId', 'body', false],
    ]);
  });
});
