import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/feed — record feed purchase
  // GET /batches/{id}/feed — list feed purchases
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
