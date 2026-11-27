import { describe, expect, it } from 'vitest';
import { can, ROUTE_PERMISSIONS } from '../../shared/permissions';
import { ROLE_ROWS, type RoleCell } from '../../src/features/landing/team-roles';

// The landing page's role table is a typed-out summary of the permission matrix. Every cell is
// checked against the matrix the API enforces, so the page cannot promise more than the server allows.
const ROLES = [
  ['owner', 'OWNER'],
  ['admin', 'ADMIN'],
  ['member', 'MEMBER'],
] as const;

describe('landing role table matches shared/permissions.ts', () => {
  for (const row of ROLE_ROWS) {
    const rule = ROUTE_PERMISSIONS.find((r) => `${r.method} ${r.path}` === row.route);
    it(`${row.label}`, () => {
      expect(rule, `route "${row.route}" exists in the matrix`).toBeDefined();
      const level = rule!.level;
      if (level === 'signed-in') throw new Error('Not a role-based route');
      const expected = ROLES.map(([, role]): RoleCell => {
        if (!can(role, level)) return 'No';
        // The one v1 exception: everyone may call the task-status route, a member only for their own tasks.
        return role === 'MEMBER' && /MEMBER: only tasks assigned to them/.test(rule!.note ?? '') ? 'Assigned only' : 'Yes';
      });
      expect(ROLES.map(([key]) => row[key])).toEqual(expected);
    });
  }
});
