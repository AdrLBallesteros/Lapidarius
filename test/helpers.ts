import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Temporary project with .lapidarius/ and an isolated Lapidarius HOME. */
export function tempProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lapidarius-test-'));
  fs.mkdirSync(path.join(root, '.lapidarius'));
  process.env.LAPIDARIUS_HOME = path.join(root, '.home');
  delete process.env.CLAUDE_PROJECT_DIR;
  return root;
}

export function write(root: string, rel: string, content: string): string {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return abs;
}
