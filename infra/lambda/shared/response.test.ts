import { describe, it, expect } from 'vitest';
import { success, created, badRequest, unauthorized, forbidden, notFound, serverError } from './response';

describe('response helpers', () => {
  it('success returns 200 with JSON body', () => {
    const res = success({ ok: true });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true });
    expect(res.headers['Content-Type']).toBe('application/json');
  });

  it('created returns 201', () => {
    const res = created({ id: '123' });
    expect(res.statusCode).toBe(201);
  });

  it('badRequest returns 400 with error code and message', () => {
    const res = badRequest('VALIDATION_ERROR', 'Invalid input');
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('VALIDATION_ERROR');
    expect(body.message).toBe('Invalid input');
  });

  it('unauthorized returns 401', () => {
    const res = unauthorized();
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body).error).toBe('UNAUTHORIZED');
  });

  it('forbidden returns 403', () => {
    const res = forbidden();
    expect(res.statusCode).toBe(403);
    expect(JSON.parse(res.body).error).toBe('FORBIDDEN');
  });

  it('notFound returns 404 with error code', () => {
    const res = notFound('BATCH_NOT_FOUND', 'Batch not found');
    expect(res.statusCode).toBe(404);
    expect(JSON.parse(res.body).error).toBe('BATCH_NOT_FOUND');
  });

  it('serverError returns 500', () => {
    const res = serverError();
    expect(res.statusCode).toBe(500);
    expect(JSON.parse(res.body).error).toBe('INTERNAL_ERROR');
  });
});
