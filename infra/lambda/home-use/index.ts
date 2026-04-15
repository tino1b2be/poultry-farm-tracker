import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/home-use — record home use withdrawal
  // GET /batches/{id}/home-use — list home use records
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
