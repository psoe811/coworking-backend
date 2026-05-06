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