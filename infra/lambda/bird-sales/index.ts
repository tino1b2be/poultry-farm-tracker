import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches/{id}/bird-sales — record bird sale
  // GET /batches/{id}/bird-sales — list bird sales
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
