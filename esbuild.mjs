// Bundles the extension, the hook, the CLI and the webview. Libraries live in
// .venv/node_modules (there is no node_modules at the root), so esbuild is loaded
// from there and that folder is given as a resolution path.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require('./.venv/node_modules/esbuild');
const watch = process.argv.includes('--watch');

const common = { bundle: true, sourcemap: true, logLevel: 'info', nodePaths: ['.venv/node_modules'] };
const node = { ...common, platform: 'node', format: 'cjs', target: 'node20' };

const contexts = await Promise.all([
  esbuild.context({ ...node, entryPoints: ['src/extension/extension.ts'], outfile: 'dist/extension.cjs', external: ['vscode'] }),
  esbuild.context({ ...node, entryPoints: ['src/hook/hook.ts'], outfile: 'dist/hook.cjs', sourcemap: false }),
  esbuild.context({ ...node, entryPoints: ['src/cli/cli.ts'], outfile: 'dist/cli.cjs', sourcemap: false }),
  esbuild.context({
    ...common,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    // main.tsx imports styles.css: esbuild emits dist/webview.js and dist/webview.css.
    entryPoints: { webview: 'webview/main.tsx' },
    outdir: 'dist',
    jsx: 'automatic',
    jsxImportSource: 'preact',
  }),
]);

if (watch) {
  await Promise.all(contexts.map(c => c.watch()));
} else {
  await Promise.all(contexts.map(c => c.rebuild()));
  await Promise.all(contexts.map(c => c.dispose()));
}
