import { db } from '../../config/db';

// REST-Antwortform: snake_case (einheitlich mit comments/reviews/sessions/participants).
type Version = {
    id: string;
    session_id: string;
    version_number: number;
    content: string;
    author_id: string;
    created_at: Date;
};

function rowToVersion(row: Record<string, unknown>): Version {
    return {
        id:             String(row.id),
        session_id:     String(row.session_id),
        version_number: Number(row.version_number),
        content:        String(row.content),
        author_id:      String(row.author_id),
        created_at:     row.created_at as Date,
    };
}

export async function createVersion(
    sessionId: string,
    content: string,
    authorId: string
): Promise<Version> {
    // Leere Versionen bringen keinen Mehrwert und verschmutzen die History.
    // trim(): Versionen die nur Whitespace enthalten gelten ebenfalls als leer.
    if (content.trim().length === 0) {
        throw new Error('Leere Versionen werden nicht gespeichert');
    }

    const client = await db.connect();
    try {
        await client.query('BEGIN');
        // Advisory lock per session: verhindert gleichzeitige Inserts mit derselben version_number
        // 64-bit Lock statt 32-bit: hashtext() gibt nur 32-bit zurück, ::bigint erweitert auf 64-bit
        // → Kollisionswahrscheinlichkeit sinkt von ~1:4Mrd auf ~1:18Trillion
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [sessionId]);

        const result = await client.query(
            `INSERT INTO history (session_id, version_number, content, author_id)
             VALUES (
                 $1,
                 (SELECT COALESCE(MAX(version_number), 0) + 1 FROM history WHERE session_id = $1),
                 $2,
                 $3
             )
             RETURNING id, session_id, version_number, content, author_id, created_at`,
            [sessionId, content, authorId]
        );

        await client.query('COMMIT');
        return rowToVersion(result.rows[0]);
    } catch (err) {
        await client.query('ROLLBACK');
        throw err;
    } finally {
        client.release();
    }
}

export async function getHistory(
    sessionId: string,
    limit = 50,
    offset = 0
): Promise<Version[]> {
    const result = await db.query(
        `SELECT id, session_id, version_number, content, author_id, created_at
         FROM history
         WHERE session_id = $1
         ORDER BY version_number ASC
         LIMIT $2 OFFSET $3`,
        [sessionId, limit, offset]
    );
    return result.rows.map(rowToVersion);
}

export async function getVersion(
    sessionId: string,
    versionNumber: number
): Promise<Version | undefined> {
    const result = await db.query(
        `SELECT id, session_id, version_number, content, author_id, created_at
         FROM history
         WHERE session_id = $1 AND version_number = $2`,
        [sessionId, versionNumber]
    );
    if (result.rows.length === 0) return undefined;
    return rowToVersion(result.rows[0]);
}

const MAX_AUTO_VERSIONS = 50;

// Löscht die ältesten automatischen Versionen (author_id = 'system') wenn das Limit überschritten wird.
// Manuell gespeicherte Versionen (echte User-IDs) bleiben immer erhalten.
export async function pruneAutoVersions(sessionId: string): Promise<void> {
    // PERF: Erst zählen — wenn ≤ MAX_AUTO_VERSIONS existieren, ist nichts zu tun.
    // Spart den teureren DELETE bei regulären Sessions die noch unter dem Limit sind.
    const countResult = await db.query(
        `SELECT count(*) FROM history WHERE session_id = $1 AND author_id = 'system'`,
        [sessionId]
    );
    if (Number(countResult.rows[0].count) <= MAX_AUTO_VERSIONS) return;

    // CTE statt NOT IN Subquery: bessere Index-Nutzung bei vielen Einträgen
    await db.query(
        `WITH keep AS (
             SELECT id FROM history
             WHERE session_id = $1 AND author_id = 'system'
             ORDER BY version_number DESC
             LIMIT $2
         )
         DELETE FROM history
         WHERE session_id = $1
           AND author_id = 'system'
           AND id NOT IN (SELECT id FROM keep)`,
        [sessionId, MAX_AUTO_VERSIONS]
    );
}

// LCS-basierter Diff (Longest Common Subsequence) — wie git diff.
// Erkennt Einfügungen und Löschungen korrekt, auch wenn sich Zeilen verschieben.
// Index-basierter Vergleich würde bei einer Einfügung am Anfang alle Folgezeilen als geändert markieren.
function computeLcsDiff(oldLines: string[], newLines: string[]): string[] {
    const m = oldLines.length;
    const n = newLines.length;

    // DP-Tabelle aufbauen: dp[i][j] = Länge der LCS von oldLines[0..i-1] und newLines[0..j-1]
    const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            dp[i][j] = oldLines[i - 1] === newLines[j - 1]
                ? dp[i - 1][j - 1] + 1
                : Math.max(dp[i - 1][j], dp[i][j - 1]);
        }
    }

    // Rückwärts durch die Tabelle: geänderte Zeilen als +/- markieren, unveränderte überspringen
    const result: string[] = [];
    let i = m, j = n;
    while (i > 0 || j > 0) {
        if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
            i--; j--; // Zeile unverändert — nicht in den Diff
        } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
            result.push(`+ ${newLines[j - 1]}`);
            j--;
        } else {
            result.push(`- ${oldLines[i - 1]}`);
            i--;
        }
    }
    return result.reverse();
}

export async function getDiff(
    sessionId: string,
    from: number,
    to: number
): Promise<{ from: number; to: number; diff: string[] } | undefined> {
    const result = await db.query(
        `SELECT id, session_id, version_number, content, author_id, created_at
         FROM history
         WHERE session_id = $1 AND version_number IN ($2, $3)`,
        [sessionId, from, to]
    );

    const v1 = result.rows.find(r => Number(r.version_number) === from);
    const v2 = result.rows.find(r => Number(r.version_number) === to);

    if (!v1 || !v2) return undefined;

    const oldLines = String(v1.content).split('\n');
    const newLines = String(v2.content).split('\n');
    const diff = computeLcsDiff(oldLines, newLines);

    return { from, to, diff };
}
