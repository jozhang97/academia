import { mkdir, cp, rm, writeFile } from 'node:fs/promises';
import { build, context } from 'esbuild';

const options = {
  entryPoints: ['web/app.mjs'],
  bundle: true,
  splitting: true,
  outdir: 'dist',
  outExtension: { '.js': '.mjs' },
  format: 'esm',
  sourcemap: false,
  minify: true,
  target: 'es2022',
};

if (process.argv.includes('--dev')) {
  const development = await context({
    ...options,
    outdir: 'web',
    write: false,
    minify: false,
    sourcemap: 'inline',
  });
  await development.watch();
  const { port } = await development.serve({ host: '127.0.0.1', port: 8000, servedir: 'web' });
  console.log(`Academia is running at http://127.0.0.1:${port}/`);
} else {
  await rm('dist', { recursive: true, force: true });
  await mkdir('dist', { recursive: true });
  await cp('web', 'dist', { recursive: true, filter: source => !source.endsWith('.mjs') });
  await build(options);
  await writeFile('dist/.nojekyll', '');
}
