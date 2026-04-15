import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /farms/inventory — record inventory entry
  // GET /farms/inventory — list inventory items
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
