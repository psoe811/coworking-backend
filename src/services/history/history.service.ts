import { db } from '../../config/db';

type Version = {
    id: string;
    sessionId: string;
    versionNumber: number;
    content: string;
    authorId: string;
    createdAt: Date;
};

function rowToVersion(row: Record<string, unknown>): Version {
    return {
        id:            String(row.id),
        sessionId:     String(row.session_id),
        versionNumber: Number(row.version_number),
        content:       String(row.content),
        authorId:      String(row.author_id),
        createdAt:     row.created_at as Date,
    };
}

export async function createVersion(
    sessionId: string,
    content: string,
    authorId: string
): Promise<Version> {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        // Advisory lock per session: verhindert gleichzeitige Inserts mit derselben version_number
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [sessionId]);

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

export async function getDiff(
    sessionId: string,
    from: number,
    to: number
): Promise<{ from: number; to: number; diff: string[] } | undefined> {
    const [v1, v2] = await Promise.all([
        getVersion(sessionId, from),
        getVersion(sessionId, to),
    ]);

    if (!v1 || !v2) return undefined;

    const oldLines = v1.content.split('\n');
    const newLines = v2.content.split('\n');
    const diff: string[] = [];

    for (let i = 0; i < Math.max(oldLines.length, newLines.length); i++) {
        const oldLine = oldLines[i];
        const newLine = newLines[i];

        if (oldLine !== newLine) {
            if (oldLine !== undefined) diff.push(`- ${oldLine}`);
            if (newLine !== undefined) diff.push(`+ ${newLine}`);
        }
    }

    return { from, to, diff };
}
