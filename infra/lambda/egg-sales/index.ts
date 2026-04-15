import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/egg-sales — record egg sale
  // GET /batches/{id}/egg-sales — list egg sales
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
