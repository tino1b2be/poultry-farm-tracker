import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // GET /batches/{id}/report — batch summary report
  // GET /farms/monthly-report — monthly farm report
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
