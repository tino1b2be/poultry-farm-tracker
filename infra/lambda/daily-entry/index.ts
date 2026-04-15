import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/daily — create/update daily entry
  // GET /batches/{id}/daily — list daily entries
  // GET /batches/{id}/daily/{date} — get single daily entry
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
