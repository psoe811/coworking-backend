// N1 (Erweiterung) — abgestufte Rollen: Rechte-Helfer, getSessionRole, requireRole.
// WICHTIG: AUTH_SERVICE_URL wird je Test gesetzt/zurückgesetzt (jest --runInBand teilt process.env).
jest.mock('../config/db', () => ({ db: { query: jest.fn() }, connectDB: jest.fn() }));

import { db } from '../config/db';
import {
  canEditModel, canGiveFeedback, canSeeInternal, getSessionRole, requireRole,
} from '../middleware/authorization';

const mockQuery = db.query as jest.Mock;
const ORIG = process.env.AUTH_SERVICE_URL;
afterEach(() => {
  if (ORIG === undefined) delete process.env.AUTH_SERVICE_URL;
  else process.env.AUTH_SERVICE_URL = ORIG;
  jest.clearAllMocks();
});

describe('Rechte-Helfer (Berechtigungsmatrix)', () => {
  it('canEditModel nur für owner/member', () => {
    expect(canEditModel('owner')).toBe(true);
    expect(canEditModel('member')).toBe(true);
    expect(canEditModel('reviewer')).toBe(false);
    expect(canEditModel('viewer')).toBe(false);
    expect(canEditModel(null)).toBe(false);
  });
  it('canGiveFeedback für owner/member/reviewer, nicht viewer', () => {
    expect(canGiveFeedback('owner')).toBe(true);
    expect(canGiveFeedback('member')).toBe(true);
    expect(canGiveFeedback('reviewer')).toBe(true);
    expect(canGiveFeedback('viewer')).toBe(false);
    expect(canGiveFeedback(null)).toBe(false);
  });
  it('canSeeInternal nur für das Team (owner/member) — reviewer/viewer NICHT', () => {
    expect(canSeeInternal('owner')).toBe(true);
    expect(canSeeInternal('member')).toBe(true);
    expect(canSeeInternal('reviewer')).toBe(false); // Dozent sieht interne Kommentare nicht
    expect(canSeeInternal('viewer')).toBe(false);
    expect(canSeeInternal(null)).toBe(false);
  });
});

describe('getSessionRole', () => {
  it('Dev-Modus (kein AUTH_SERVICE_URL): owner, ohne DB-Abfrage', async () => {
    delete process.env.AUTH_SERVICE_URL;
    await expect(getSessionRole('u1', 's1')).resolves.toBe('owner');
    expect(mockQuery).not.toHaveBeenCalled();
  });
  it('Prod: liefert die Rolle aus der DB', async () => {
    process.env.AUTH_SERVICE_URL = 'http://auth';
    mockQuery.mockResolvedValueOnce({ rows: [{ role: 'viewer' }] });
    await expect(getSessionRole('u1', 's1')).resolves.toBe('viewer');
  });
  it('Prod: kein Mitglied → null', async () => {
    process.env.AUTH_SERVICE_URL = 'http://auth';
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(getSessionRole('u1', 's1')).resolves.toBeNull();
  });
});

describe('requireRole', () => {
  const run = async (mw: ReturnType<typeof requireRole>, userRole: string | null) => {
    if (process.env.AUTH_SERVICE_URL && userRole) mockQuery.mockResolvedValueOnce({ rows: [{ role: userRole }] });
    else if (process.env.AUTH_SERVICE_URL) mockQuery.mockResolvedValueOnce({ rows: [] });
    const req = { user: { id: 'u1' }, params: { id: 's1' } } as never;
    const json = jest.fn();
    const res = { status: jest.fn().mockReturnValue({ json }) } as never;
    const next = jest.fn();
    await mw(req, res, next);
    return { next, status: (res as { status: jest.Mock }).status, json };
  };

  it('Dev-Modus: lässt immer durch', async () => {
    delete process.env.AUTH_SERVICE_URL;
    const { next, status } = await run(requireRole('owner'), 'viewer');
    expect(next).toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });
  it('Prod: erlaubte Rolle → next', async () => {
    process.env.AUTH_SERVICE_URL = 'http://auth';
    const { next } = await run(requireRole('owner', 'member', 'reviewer'), 'reviewer');
    expect(next).toHaveBeenCalled();
  });
  it('Prod: viewer darf kein Feedback → 403', async () => {
    process.env.AUTH_SERVICE_URL = 'http://auth';
    const { next, status, json } = await run(requireRole('owner', 'member', 'reviewer'), 'viewer');
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ error: expect.objectContaining({ status: 403 }) }));
  });
  it('Prod: Nicht-Mitglied → 403', async () => {
    process.env.AUTH_SERVICE_URL = 'http://auth';
    const { next, status } = await run(requireRole('owner'), null);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
  });
});
