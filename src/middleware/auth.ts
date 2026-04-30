import { Request, Response, NextFunction } from 'express';
// TODO M12: echte Token-Validierung gegen Projekt 1 / CAS
export const authMiddleware = (req: Request, _res: Response, next: NextFunction): void => {
  (req as Request & { user?: { id: string; name: string } }).user = { id: 'dev-user', name: 'Dev User' };
  next();
};
