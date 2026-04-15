import { describe, it, expect } from 'vitest';
import { extractClaims, checkRole } from './auth';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

describe('extractClaims', () => {
  it('extracts userId and email from JWT claims', () => {
    const event = {
      requestContext: {
        authorizer: {
          jwt: {
            claims: { sub: 'user-123', email: 'test@example.com' },
          },
        },
      },
    } as unknown as APIGatewayProxyEventV2;

    const claims = extractClaims(event);
    expect(claims.userId).toBe('user-123');
    expect(claims.email).toBe('test@example.com');
  });

  it('throws when no authorizer present', () => {
    const event = { requestContext: {} } as unknown as APIGatewayProxyEventV2;
    expect(() => extractClaims(event)).toThrow('Missing JWT claims');
  });
});

describe('checkRole', () => {
  it('returns true when role is in allowed list', () => {
    expect(checkRole('owner', ['owner', 'operator'])).toBe(true);
  });

  it('returns false when role is not in allowed list', () => {
    expect(checkRole('viewer', ['owner', 'operator'])).toBe(false);
  });
});
