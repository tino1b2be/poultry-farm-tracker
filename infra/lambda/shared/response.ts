const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
};

export interface ErrorBody {
  error: string;
  message: string;
}

function jsonResponse(statusCode: number, body: unknown) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(body),
  };
}

export function success(body: unknown) {
  return jsonResponse(200, body);
}

export function created(body: unknown) {
  return jsonResponse(201, body);
}

export function badRequest(error: string, message: string) {
  return jsonResponse(400, { error, message } as ErrorBody);
}

export function unauthorized(message = 'Unauthorized') {
  return jsonResponse(401, { error: 'UNAUTHORIZED', message } as ErrorBody);
}

export function forbidden(message = 'Forbidden') {
  return jsonResponse(403, { error: 'FORBIDDEN', message } as ErrorBody);
}

export function notFound(error: string, message: string) {
  return jsonResponse(404, { error, message } as ErrorBody);
}

export function serverError(message = 'Internal server error') {
  return jsonResponse(500, { error: 'INTERNAL_ERROR', message } as ErrorBody);
}
