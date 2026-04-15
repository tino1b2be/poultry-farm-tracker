import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  // POST /batches — create a new batch
  // GET /batches — list batches
  // PUT /batches/{id} — update batch (archive)
  // GET /batches/{id}/compare — compare batches
  return { statusCode: 501, body: JSON.stringify({ message: 'Not implemented' }) };
};
