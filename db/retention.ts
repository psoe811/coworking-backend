// M21 — Aufbewahrungsjob (CLI/Cron): löscht inaktive Sessions älter als die Frist.
// Aufruf:  npm run retention            (Frist aus RETENTION_MONTHS, Standard 6)
//          npm run retention -- 12      (Frist in Monaten als Argument)
import 'dotenv/config';
import { pruneInactiveSessions } from '../src/services/dataGovernance/dataGovernance.service';
import { db } from '../src/config/db';
import { logger } from '../src/config/logger';

const months = Number(process.argv[2] ?? process.env.RETENTION_MONTHS ?? 6);

pruneInactiveSessions(months)
  .then((deleted) => logger.info(`[Retention] ${deleted} inaktive Session(s) gelöscht (älter als ${months} Monate).`))
  .catch((err) => { logger.error({ err }, '[Retention] fehlgeschlagen'); process.exitCode = 1; })
  .finally(() => db.end());
