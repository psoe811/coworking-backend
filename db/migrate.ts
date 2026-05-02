import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { db } from '../src/config/db';

async function migrate() {
  const migrationsDir = join(__dirname, 'migrations');

  const files = readdirSync(migrationsDir)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = readFileSync(join(migrationsDir, file), 'utf-8');
    console.log(`Führe Migration aus: ${file}`);
    await db.query(sql);
    console.log(`✓ ${file} erfolgreich`);
  }

  await db.end();
  console.log('Alle Migrationen abgeschlossen.');
}

migrate().catch(err => {
  console.error('Migration fehlgeschlagen:', err.message);
  process.exit(1);
});