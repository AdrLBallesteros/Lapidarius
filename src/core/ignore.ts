// .lapidariusignore: files whose content Lapidarius never stores (it only records
// that they changed). The syntax is the usual .gitignore one: comments, "!" to
// re-include, a leading "/" to anchor to the folder, a trailing "/" for folders,
// and *, ** and ? wildcards. Limitation: patterns are read only from the
// .lapidariusignore at the folder root, not from nested ones.
import * as fs from 'node:fs';
import * as path from 'node:path';

export const IGNORE_FILE = '.lapidariusignore';

export const DEFAULT_IGNORE = `# Lapidarius records that these files changed, but never their content (it is stored as ********).
# Same syntax as .gitignore.
.env
.env.*
*.pem
*.key
*.p12
*.pfx
id_rsa*
id_ed25519*
secrets/
credentials*
`;

interface Rule {
  re: RegExp;
  negate: boolean;
}

function globToRegex(glob: string): string {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // "**/" matches any number of folders (also none); a trailing "**" matches everything.
        if (glob[i + 2] === '/') {
          re += '(?:.*/)?';
          i += 2;
        } else {
          re += '.*';
          i++;
        }
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return re;
}

export function parseIgnore(text: string): Rule[] {
  const rules: Rule[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    const dirOnly = line.endsWith('/');
    line = line.replace(/\/+$/, '');
    // A pattern with a slash (other than at the end) is anchored to the folder root.
    const anchored = line.includes('/');
    line = line.replace(/^\//, '');
    const body = globToRegex(line);
    // A folder pattern also matches everything inside it; a file pattern may match a folder too.
    const tail = dirOnly ? '/.*' : '(?:/.*)?';
    rules.push({ re: new RegExp(`^${anchored ? '' : '(?:.*/)?'}${body}${tail}$`), negate });
  }
  return rules;
}

/** Whether a path (relative to the folder, with "/") is ignored. The last matching rule wins. */
export function isIgnored(rules: Rule[], rel: string): boolean {
  let ignored = false;
  for (const r of rules) if (r.re.test(rel)) ignored = !r.negate;
  return ignored;
}

/** Rules of a folder's .lapidariusignore (none if the file is missing). */
export function readIgnore(folder: string): Rule[] {
  try {
    return parseIgnore(fs.readFileSync(path.join(folder, IGNORE_FILE), 'utf8'));
  } catch {
    return [];
  }
}
