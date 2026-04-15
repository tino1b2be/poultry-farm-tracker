import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/vaccinations — record vaccination
  // GET /batches/{id}/vaccinations — list vaccinations
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
