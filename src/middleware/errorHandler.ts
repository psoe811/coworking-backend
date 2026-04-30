import { Request, Response, NextFunction } from 'express';
export interface AppError extends Error { statusCode?: number; }
export const errorHandler = (err: AppError, _req: Request, res: Response, _next: NextFunction): void => {
  const statusCode = err.statusCode ?? 500;
  console.error('[Error ' + statusCode + '] ' + err.message);
  res.status(statusCode).json({ error: { message: err.message ?? 'Interner Serverfehler', status: statusCode } });
};
