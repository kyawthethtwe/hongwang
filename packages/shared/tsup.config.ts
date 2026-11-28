import { defineConfig } from 'tsup';

export default defineConfig({
  // `phone` and `mask` are separate entries to keep libphonenumber-js out of the root bundle.
  entry: ['src/index.ts', 'src/phone.ts', 'src/mask.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: false, // other packages typecheck against dist while it rebuilds
  target: 'es2022',
});
