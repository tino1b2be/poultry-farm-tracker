import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /farms/invites — generate invite code
  // GET /farms/team — list team members
  // PUT /farms/team/{userId} — update team member role
  // DELETE /farms/team/{userId} — remove team member
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
