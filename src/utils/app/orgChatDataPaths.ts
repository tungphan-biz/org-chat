/**
 * Org-Chat local storage policy.
 *
 * A workspace manifest or legacy dbFolder setting must never redirect this
 * application's databases to Deplao.app or another program's profile.
 * Keep this module dependency-free so it can be tested outside Electron.
 */
import * as path from 'node:path';
import * as fs from 'node:fs';

export function resolveOrgChatDbPath(userData: string, relativeDbPath: string): string {
    if (typeof relativeDbPath !== 'string' || relativeDbPath.length > 256
        || !relativeDbPath || relativeDbPath.includes('\\')
        || relativeDbPath.includes('\0')
        || path.isAbsolute(relativeDbPath) || path.win32.isAbsolute(relativeDbPath)
        || relativeDbPath.split('/').some(segment => !segment || segment === '.' || segment === '..')) {
        throw new Error('Org-Chat: đường dẫn cơ sở dữ liệu phải nằm trong hồ sơ riêng');
    }

    const root = path.resolve(userData);
    const target = path.resolve(root, relativeDbPath);
    if (path.extname(target).toLowerCase() !== '.db'
        || target === root || !target.startsWith(root + path.sep)) {
        throw new Error('Org-Chat: từ chối cơ sở dữ liệu nằm ngoài thư mục riêng');
    }

    // Reject existing symlinks at any component, not just the final .db.
    // In particular workspace-*/media/ may otherwise redirect to another app.
    for (const entry of [root, ...relativeDbPath.split('/').reduce<string[]>((parts, segment) => {
        parts.push(path.join(parts.at(-1) || root, segment));
        return parts;
    }, [])]) {
        try {
            if (fs.lstatSync(entry).isSymbolicLink()) {
                throw new Error('Org-Chat: từ chối đường dẫn cơ sở dữ liệu qua symlink');
            }
        } catch (error: any) {
            if (error?.code !== 'ENOENT') throw error;
        }
    }
    return target;
}

/** Accept an absolute DB path only if it resolves into this app's private data root. */
export function assertOrgChatAbsoluteDbPath(userData: string, candidate: string): string {
    if (typeof candidate !== 'string' || !path.isAbsolute(candidate)) {
        throw new Error('Org-Chat: cần đường dẫn cơ sở dữ liệu tuyệt đối trong hồ sơ riêng');
    }
    const root = path.resolve(userData);
    const relative = path.relative(root, path.resolve(candidate));
    return resolveOrgChatDbPath(root, relative);
}
