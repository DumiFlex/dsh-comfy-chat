// Builds lib/index.js (host, ESM) and lib/client.js (browser, in the wrapper
// dsh's module loader expects). dsh provides react and @deepseek-ai/*.
import { build } from 'esbuild'

process.chdir(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))

await Promise.all([
  build({
    entryPoints: ['src/index.ts'], outfile: 'lib/index.js',
    bundle: true, format: 'esm', platform: 'node', target: 'node22', logLevel: 'warning',
  }),
  build({
    entryPoints: ['src/client/index.tsx'], outfile: 'lib/client.js',
    bundle: true, format: 'cjs', platform: 'browser', target: 'es2022', jsx: 'automatic', charset: 'utf8',
    external: ['react', 'react/jsx-runtime', '@deepseek-ai/*'], logLevel: 'warning',
    banner: { js: 'window.__ModuleLoader__.load({id:"dsh-comfy-chat",factory:require=>{var module={exports:{}},exports=module.exports;' },
    footer: { js: 'return module.exports}});' },
  }),
])
console.log('built lib/index.js and lib/client.js')
