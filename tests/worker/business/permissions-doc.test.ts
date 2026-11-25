import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderPermissionsDoc } from '../../../scripts/lib/permissions-doc.ts';

describe('docs/PERMISSIONS.md', () => {
  it('matches shared/permissions.ts (run npm.cmd run docs:permissions if this fails)', () => {
    const path = fileURLToPath(new URL('../../../docs/PERMISSIONS.md', import.meta.url).href);
    expect(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).toBe(renderPermissionsDoc());
  });
});
