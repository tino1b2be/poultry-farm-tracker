import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /farms — create a new farm
  // GET /farms/me — get current user's farm(s)
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
