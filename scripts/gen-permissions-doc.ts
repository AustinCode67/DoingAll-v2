// npm.cmd run docs:permissions: regenerate docs/PERMISSIONS.md from shared/permissions.ts.
import { writeFileSync } from 'node:fs';
import { renderPermissionsDoc } from './lib/permissions-doc.ts';

writeFileSync(new URL('../docs/PERMISSIONS.md', import.meta.url), renderPermissionsDoc());
console.log('docs/PERMISSIONS.md written');
