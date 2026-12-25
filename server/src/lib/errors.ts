import { NextFunction, Request, Response } from 'express';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction) {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
}

// Express identifies error middleware by its four-argument signature.
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  const requestId = req.id;
  // The request logger prints one entry per request and adds this error's stack to it.
  res.locals.error = err;

  if (err instanceof AppError) {
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details, requestId },
    });
    return;
  }

  // body-parser failures (malformed JSON, payload too large)
  if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
    res.status(err.status ?? 400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Request body could not be read', requestId },
    });
    return;
  }

  res.status(500).json({
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', requestId },
  });
}
