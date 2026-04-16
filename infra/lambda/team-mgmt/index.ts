import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { extractClaims, getUserProfile } from '../shared/auth';
import { farmPK, SK, putItem, query, updateItem, deleteItem, getItem } from '../shared/db';
import { inviteSchema } from '../shared/validation';
import {
  success,
  created,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  serverError,
} from '../shared/response';
import { randomBytes } from 'crypto';

const INVITE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const INVITE_CODE_LENGTH = 8;
const INVITE_EXPIRY_DAYS = 7;

function generateInviteCode(): string {
  const bytes = randomBytes(INVITE_CODE_LENGTH);
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_CHARS[bytes[i] % INVITE_CHARS.length];
  }
  return code;
}

export const handler = async (
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> => {
  try {
    const method = event.requestContext.http.method;
    const path = event.rawPath;

    let claims;
    try {
      claims = extractClaims(event);
    } catch {
      return unauthorized('Missing or invalid authentication');
    }

    // POST /farms/join — redeem invite code (no profile required)
    if (method === 'POST' && path === '/farms/join') {
      return handleJoin(event, claims.userId, claims.email);
    }

    const profile = await getUserProfile(claims.userId);
    if (!profile) {
      return forbidden('User has no farm association');
    }

    // POST /farms/invites — generate invite code (Owner only)
    if (method === 'POST' && path === '/farms/invites') {
      if (profile.role !== 'owner') return forbidden('Only the farm owner can create invites');
      return handleCreateInvite(event, profile.farmId, claims.userId);
    }

    // GET /farms/team — list team members (Owner only)
    if (method === 'GET' && path === '/farms/team') {
      if (profile.role !== 'owner') return forbidden('Only the farm owner can view the team');
      return handleListTeam(profile.farmId);
    }

    // PUT /farms/team/{userId} — update team member role (Owner only)
    const putMatch = method === 'PUT' && path.match(/^\/farms\/team\/([^/]+)$/);
    if (putMatch) {
      if (profile.role !== 'owner') return forbidden('Only the farm owner can update roles');
      return handleUpdateRole(profile.farmId, putMatch[1], event);
    }

    // DELETE /farms/team/{userId} — remove team member (Owner only)
    const deleteMatch = method === 'DELETE' && path.match(/^\/farms\/team\/([^/]+)$/);
    if (deleteMatch) {
      if (profile.role !== 'owner') return forbidden('Only the farm owner can remove members');
      return handleRemoveMember(profile.farmId, deleteMatch[1]);
    }

    return badRequest('NOT_FOUND', `Unsupported route: ${method} ${path}`);
  } catch (err) {
    console.error('teamMgmt error:', err);
    return serverError('Internal server error');
  }
};

async function handleCreateInvite(
  event: APIGatewayProxyEventV2,
  farmId: string,
  userId: string,
): Promise<APIGatewayProxyResultV2> {
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { role } = parsed.data;
  const code = generateInviteCode();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_EXPIRY_DAYS * 24 * 60 * 60 * 1000);

  await putItem({
    PK: farmPK(farmId),
    SK: SK.invite(code),
    GSI1PK: `INVITE#${code}`,
    GSI1SK: farmPK(farmId),
    code,
    role,
    createdBy: userId,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    used: false,
    usedBy: null,
  });

  const domain = process.env.FRONTEND_DOMAIN || 'localhost:5173';
  const protocol = domain.startsWith('localhost') ? 'http' : 'https';
  const inviteLink = `${protocol}://${domain}/join/${code}`;

  return created({
    inviteCode: code,
    inviteLink,
    expiresAt: expiresAt.toISOString(),
    role,
  });
}

async function handleListTeam(farmId: string): Promise<APIGatewayProxyResultV2> {
  const items = await query(farmPK(farmId), 'USER#');
  const members = items.map((item) => ({
    userId: item.userId,
    name: item.name,
    email: item.email,
    role: item.role,
    joinDate: item.joinDate,
  }));
  return success({ members });
}

async function handleUpdateRole(
  farmId: string,
  targetUserId: string,
  event: APIGatewayProxyEventV2,
): Promise<APIGatewayProxyResultV2> {
  const targetProfile = await getItem(farmPK(farmId), SK.user(targetUserId));
  if (!targetProfile) {
    return notFound('USER_NOT_FOUND', 'Team member not found');
  }

  if (targetProfile.role === 'owner') {
    return forbidden("Cannot change the owner's role");
  }

  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const parsed = inviteSchema.safeParse(body);
  if (!parsed.success) {
    const message = parsed.error.errors.map((e) => e.message).join('; ');
    return badRequest('VALIDATION_ERROR', message);
  }

  const { role } = parsed.data;
  await updateItem(farmPK(farmId), SK.user(targetUserId), { role });

  return success({ userId: targetUserId, role, updated: true });
}

async function handleRemoveMember(
  farmId: string,
  targetUserId: string,
): Promise<APIGatewayProxyResultV2> {
  const targetProfile = await getItem(farmPK(farmId), SK.user(targetUserId));
  if (!targetProfile) {
    return notFound('USER_NOT_FOUND', 'Team member not found');
  }

  if (targetProfile.role === 'owner') {
    return forbidden('Cannot remove the farm owner');
  }

  await deleteItem(farmPK(farmId), SK.user(targetUserId));

  return success({ userId: targetUserId, removed: true });
}

async function handleJoin(
  event: APIGatewayProxyEventV2,
  userId: string,
  email: string,
): Promise<APIGatewayProxyResultV2> {
  let body: unknown;
  try {
    body = JSON.parse(event.body || '{}');
  } catch {
    return badRequest('INVALID_JSON', 'Request body must be valid JSON');
  }

  const { code, name } = body as { code?: string; name?: string };
  if (!code || typeof code !== 'string') {
    return badRequest('VALIDATION_ERROR', 'Invite code is required');
  }

  return redeemInviteCode(code.toUpperCase(), userId, email, name);
}

export async function redeemInviteCode(
  code: string,
  userId: string,
  email: string,
  name?: string,
): Promise<APIGatewayProxyResultV2> {
  // Look up invite code via GSI-1
  const items = await query(`INVITE#${code}`, undefined, 'GSI1', 'GSI1PK', 'GSI1SK');
  if (!items.length) {
    return badRequest('INVALID_INVITE_CODE', 'Invite code not found');
  }

  const invite = items[0];

  if (invite.used) {
    return badRequest('INVALID_INVITE_CODE', 'Invite code has already been used');
  }

  const expiresAt = new Date(invite.expiresAt as string);
  if (new Date() > expiresAt) {
    return badRequest('INVALID_INVITE_CODE', 'Invite code has expired');
  }

  const farmId =
    (invite.farmId as string) || (invite.GSI1SK as string).replace('FARM#', '');
  const role = invite.role as string;
  const now = new Date().toISOString();

  // Create user profile with assigned farm and role
  await putItem({
    PK: farmPK(farmId),
    SK: SK.user(userId),
    GSI1PK: `USER#${userId}`,
    GSI1SK: farmPK(farmId),
    userId,
    email,
    name: name || email,
    role,
    farmId,
    joinDate: now,
  });

  // Mark invite code as used
  await updateItem(farmPK(farmId), SK.invite(code), {
    used: true,
    usedBy: userId,
  });

  return success({ farmId, role, joined: true });
}
