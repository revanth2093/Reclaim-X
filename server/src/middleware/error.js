import { logger } from '../utils/logger.js';

export class HttpError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function notFoundHandler(_req, res) {
  return res.status(404).json({ data: null, error: 'Endpoint not found' });
}

export function errorHandler(err, _req, res, _next) {
  const status = err.statusCode || (err.name === 'CastError' ? 400 : 500);
  if (status >= 500) {
    logger.error('Unhandled server error', { message: err.message });
  }
  const message =
    status >= 500 ? 'Internal server error' : err.message || 'Request failed';
  return res.status(status).json({ data: null, error: message });
}
