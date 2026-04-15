import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/expenses — record expense
  // GET /batches/{id}/expenses — list expenses
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
