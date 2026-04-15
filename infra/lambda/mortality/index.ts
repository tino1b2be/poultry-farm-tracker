import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/mortality — record mortality detail
  // GET /batches/{id}/mortality — list mortality details
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
