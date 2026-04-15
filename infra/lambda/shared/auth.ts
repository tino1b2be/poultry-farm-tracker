import type { APIGatewayProxyEventV2 } from 'aws-lambda';
import { query } from './db';

export interface UserClaims {
  userId: string;
  email: string;
}

export type UserRole = 'owner' | 'operator' | 'viewer';

export interface UserProfile {
  userId: string;
  email: string;
  name: string;
  role: UserRole;
  farmId: string;
}

export function extractClaims(event: APIGatewayProxyEventV2): UserClaims {
  const claims = (event.requestContext as any)?.authorizer?.jwt?.claims;
  if (!claims) {
    throw new Error('Missing JWT claims');
  }
  return {
    userId: claims.sub as string,
    email: (claims.email as string) ?? '',
  };
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  const items = await query(`USER#${userId}`, undefined, 'GSI1', 'GSI1PK', 'GSI1SK');
  if (!items.length) return null;

  const item = items[0];
  return {
    userId: item.userId as string,
    email: item.email as string,
    name: item.name as string,
    role: item.role as UserRole,
    farmId: item.farmId as string,
  };
}

export function checkRole(userRole: string, allowedRoles: string[]): boolean {
  return allowedRoles.includes(userRole);
}
