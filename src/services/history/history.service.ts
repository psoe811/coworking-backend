type Version = {
    id: string;
    sessionId: string;
    versionNumber: number;
    content: string;
    authorId: string;
    createdAt: Date;
};

const versions: Version[] = [];

export function createVersion(
    sessionId: string,
    content: string,
    authorId: string
): Version {
    const sessionVersions = versions.filter(
        v => v.sessionId === sessionId
    );

    const newVersion: Version = {
        id: crypto.randomUUID(),
        sessionId,
        versionNumber: sessionVersions.length + 1,
        content,
        authorId,
        createdAt: new Date(),
    };

    versions.push(newVersion);

    return newVersion;
}

export function getHistory(sessionId: string): Version[] {
    return versions.filter(v => v.sessionId === sessionId);
}

export function getVersion(
    sessionId: string,
    versionNumber: number
): Version | undefined {
    return versions.find(
        v =>
            v.sessionId === sessionId &&
            v.versionNumber === versionNumber
    );
}

export function getDiff(
    sessionId: string,
    from: number,
    to: number
) {
    const v1 = getVersion(sessionId, from);
    const v2 = getVersion(sessionId, to);

    if (!v1 || !v2) {
        return undefined;
    }

    const oldLines = v1.content.split('\n');
    const newLines = v2.content.split('\n');

    const diff: string[] = [];

    for (let i = 0; i < Math.max(oldLines.length, newLines.length); i++) {
        const oldLine = oldLines[i];
        const newLine = newLines[i];

        if (oldLine !== newLine) {
            if (oldLine !== undefined) {
                diff.push(`- ${oldLine}`);
            }

            if (newLine !== undefined) {
                diff.push(`+ ${newLine}`);
            }
        }
    }

    return {
        from,
        to,
        diff,
    };
}