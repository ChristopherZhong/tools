export default {
  // Format first, then typecheck the whole project. Function tasks are used
  // for TS files so filenames are handled explicitly: plain string tasks get
  // filenames appended, which would turn `tsc --noEmit` into
  // `tsc --noEmit <files>` and fail with TS5112 against the root tsconfig.
  '*.{ts,tsx}': (files: string[]) => [
    `prettier --write ${files.map((file) => `"${file}"`).join(' ')}`,
    'tsc --noEmit',
  ],
  '*.{js,jsx,cjs,mjs,json,css,html,md,yml,yaml}': 'prettier --write',
};
