import * as fs from 'node:fs';

/** Match a regular opened file to its current project or lock path. */
export function matchesFileIdentity(filename: string, handle: fs.BigIntStats, named: fs.BigIntStats | undefined): boolean {
  if (!named?.isFile() || !handle.isFile() || handle.nlink !== 1n || named.nlink !== 1n || handle.ino === 0n || named.ino !== handle.ino) return false;
  if (named.dev === handle.dev) return true;
  // Some Windows Node releases report device zero for path stats, but expose the volume through an open handle.
  if (process.platform !== 'win32' || named.dev !== 0n || handle.dev === 0n) return false;
  let fd: number | undefined;
  try {
    fd = fs.openSync(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const reopened = fs.fstatSync(fd, { bigint: true });
    const current = fs.lstatSync(filename, { bigint: true, throwIfNoEntry: false });
    return reopened.isFile() && reopened.nlink === 1n && reopened.dev === handle.dev && reopened.ino === handle.ino &&
      current?.isFile() === true && current.nlink === 1n && current.dev === named.dev && current.ino === named.ino;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}


/** Install without replacing an existing file, also on Windows folders that cannot create hard links. */
export function publishNewFile(temporary: string, filename: string, content: string | Buffer, mode = 0o600) {
  const staged = fs.lstatSync(temporary, { bigint: true });
  if (!staged.isFile() || staged.nlink !== 1n) throw new Error('Unexpected staged file.');
  try {
    fs.linkSync(temporary, filename);
    return staged;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (!['EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(code ?? '')) throw error;
  }
  // Use the caller's bytes, never a reopened staging path. Exclusive creation rejects intervening files.
  const fd = fs.openSync(filename, 'wx', mode);
  try {
    fs.writeFileSync(fd, content);
    fs.fsyncSync(fd);
    const handle = fs.fstatSync(fd, { bigint: true });
    const named = fs.lstatSync(filename, { bigint: true });
    if (!matchesFileIdentity(filename, handle, named)) throw new Error('File identity changed during creation.');
    return named;
  } finally { fs.closeSync(fd); }
}

/** Publish a prepared SQLite database without replacing another writer's project store. */
export function publishNewDatabase(temporary: string, filename: string): void {
  try { fs.linkSync(temporary, filename); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EEXIST') return;
    if (!['EPERM', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP'].includes(code ?? '')) throw error;
    // Sandboxed Windows folders and some external drives support ordinary files but no hard links.
    // Callers validate the destination and its project-specific metadata before use.
    const file = fs.lstatSync(temporary);
    if (!file.isFile() || file.nlink !== 1 || file.size > 1024 * 1024) throw error;
    try { fs.copyFileSync(temporary, filename, fs.constants.COPYFILE_EXCL); }
    catch (copyError) { if ((copyError as NodeJS.ErrnoException).code !== 'EEXIST') throw copyError; }
  }
}
