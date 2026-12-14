import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  PREFERENCES_CONSTRAINTS,
  resolveEffectiveTheme,
  sanitizeEmployeePreferences,
} from './src/utils/preferencesValidation';

interface MockAuthContext {
  uid: string;
  emailVerified: boolean;
}

/**
 * Pure mirror of the Eight Pillars rules predicate in firestore.rules so all 12 Dirty Dozen
 * adversarial payloads are deterministically verified in automated CI/unit runs.
 */
function simulateEmployeePrefsRule(params: {
  op: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: MockAuthContext | null;
  pathUserId: string;
  incoming?: Record<string, unknown>;
  existing?: Record<string, unknown>;
  requestTime: number;
}): boolean {
  const { op, auth, pathUserId, incoming, existing, requestTime } = params;

  const isSignedIn = auth !== null;
  const isVerifiedUser = isSignedIn && auth.emailVerified === true;
  const isValidId =
    typeof pathUserId === 'string' &&
    pathUserId.length >= 1 &&
    pathUserId.length <= PREFERENCES_CONSTRAINTS.USER_ID_MAX_LEN &&
    PREFERENCES_CONSTRAINTS.USER_ID_PATTERN.test(pathUserId);
  const isOwner = isSignedIn && auth.uid === pathUserId;

  if (op === 'list') return false;
  if (op === 'get') return isSignedIn && isValidId && isOwner;
  if (op === 'delete') return isVerifiedUser && isValidId && isOwner;

  if (!incoming) return false;
  const keys = Object.keys(incoming);
  const required = PREFERENCES_CONSTRAINTS.REQUIRED_KEYS as readonly string[];
  const hasAll = required.every((k) => keys.includes(k));
  const hasOnly = keys.every((k) => required.includes(k));

  const validBlueprint =
    hasAll &&
    hasOnly &&
    typeof incoming.userId === 'string' &&
    incoming.userId === pathUserId &&
    incoming.userId === auth?.uid &&
    PREFERENCES_CONSTRAINTS.USER_ID_PATTERN.test(incoming.userId) &&
    typeof incoming.displayName === 'string' &&
    incoming.displayName.length >= 1 &&
    incoming.displayName.length <= PREFERENCES_CONSTRAINTS.DISPLAY_NAME_MAX_LEN &&
    typeof incoming.department === 'string' &&
    incoming.department.length >= 1 &&
    incoming.department.length <= PREFERENCES_CONSTRAINTS.DEPARTMENT_MAX_LEN &&
    typeof incoming.themeMode === 'string' &&
    (PREFERENCES_CONSTRAINTS.ALLOWED_THEMES as readonly string[]).includes(incoming.themeMode) &&
    typeof incoming.activeMaterialId === 'string' &&
    incoming.activeMaterialId.length >= PREFERENCES_CONSTRAINTS.MATERIAL_ID_MIN_LEN &&
    incoming.activeMaterialId.length <= PREFERENCES_CONSTRAINTS.MATERIAL_ID_MAX_LEN &&
    PREFERENCES_CONSTRAINTS.MATERIAL_ID_PATTERN.test(incoming.activeMaterialId) &&
    typeof incoming.createdAt === 'number' &&
    typeof incoming.updatedAt === 'number';

  if (op === 'create') {
    return (
      isVerifiedUser &&
      isValidId &&
      isOwner &&
      validBlueprint &&
      incoming.createdAt === requestTime &&
      incoming.updatedAt === requestTime
    );
  }

  // op === 'update'
  if (!existing) return false;
  const affectedKeys = keys.filter((k) => incoming[k] !== existing[k]);
  const allowedAction =
    affectedKeys.every((k) => ['themeMode', 'updatedAt'].includes(k)) ||
    affectedKeys.every((k) => ['activeMaterialId', 'updatedAt'].includes(k)) ||
    affectedKeys.every((k) => ['displayName', 'department', 'updatedAt'].includes(k)) ||
    affectedKeys.every((k) =>
      ['displayName', 'department', 'themeMode', 'activeMaterialId', 'updatedAt'].includes(k)
    );

  return (
    isVerifiedUser &&
    isValidId &&
    isOwner &&
    validBlueprint &&
    incoming.userId === existing.userId &&
    incoming.createdAt === existing.createdAt &&
    incoming.updatedAt === requestTime &&
    allowedAction
  );
}

const NOW = 1_765_000_000_000;
const BASE_DOC = {
  userId: 'emp_01',
  displayName: 'Alex Rivera',
  department: 'Additive Manufacturing',
  themeMode: 'light',
  activeMaterialId: 'hp-pa12-mjf',
  createdAt: NOW,
  updatedAt: NOW,
};

test('Dirty Dozen security assertions all return PERMISSION_DENIED', () => {
  // 1. Unauthenticated read/create
  assert.equal(
    simulateEmployeePrefsRule({ op: 'get', auth: null, pathUserId: 'emp_01', requestTime: NOW }),
    false
  );
  // 2. Unverified email write
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'create',
      auth: { uid: 'emp_01', emailVerified: false },
      pathUserId: 'emp_01',
      incoming: BASE_DOC,
      requestTime: NOW,
    }),
    false
  );
  // 3. Cross-employee read
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'get',
      auth: { uid: 'emp_02', emailVerified: true },
      pathUserId: 'emp_01',
      requestTime: NOW,
    }),
    false
  );
  // 4. Collection scraping (list)
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'list',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      requestTime: NOW,
    }),
    false
  );
  // 5. Identity spoofing on create
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'create',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      incoming: { ...BASE_DOC, userId: 'emp_02' },
      requestTime: NOW,
    }),
    false
  );
  // 6. Path ID poisoning
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'create',
      auth: { uid: '../admin', emailVerified: true },
      pathUserId: '../admin',
      incoming: { ...BASE_DOC, userId: '../admin' },
      requestTime: NOW,
    }),
    false
  );
  // 7. Shadow field injection
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'create',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      incoming: { ...BASE_DOC, role: 'admin' },
      requestTime: NOW,
    }),
    false
  );
  // 8. Invalid theme enum
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, themeMode: 'neon', updatedAt: NOW + 10 },
      requestTime: NOW + 10,
    }),
    false
  );
  // 9. Oversized string DoS
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, displayName: 'A'.repeat(200), updatedAt: NOW + 10 },
      requestTime: NOW + 10,
    }),
    false
  );
  // 10. Immutable createdAt tampering
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, createdAt: NOW - 500, updatedAt: NOW + 10 },
      requestTime: NOW + 10,
    }),
    false
  );
  // 11. Client timestamp forgery
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, themeMode: 'dark', updatedAt: NOW - 999 },
      requestTime: NOW + 10,
    }),
    false
  );
  // 12. Invalid material ID pattern
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, activeMaterialId: 'PLA; DROP TABLE', updatedAt: NOW + 10 },
      requestTime: NOW + 10,
    }),
    false
  );
});

test('Legitimate verified employee create & themeMode update succeed', () => {
  assert.equal(
    simulateEmployeePrefsRule({
      op: 'create',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      incoming: BASE_DOC,
      requestTime: NOW,
    }),
    true
  );

  assert.equal(
    simulateEmployeePrefsRule({
      op: 'update',
      auth: { uid: 'emp_01', emailVerified: true },
      pathUserId: 'emp_01',
      existing: BASE_DOC,
      incoming: { ...BASE_DOC, themeMode: 'system', updatedAt: NOW + 100 },
      requestTime: NOW + 100,
    }),
    true
  );
});

test('resolveEffectiveTheme & sanitizeEmployeePreferences behave accurately', () => {
  assert.equal(resolveEffectiveTheme('light', true), 'light');
  assert.equal(resolveEffectiveTheme('dark', false), 'dark');
  assert.equal(resolveEffectiveTheme('system', true), 'dark');
  assert.equal(resolveEffectiveTheme('system', false), 'light');

  const sanitized = sanitizeEmployeePreferences({
    userId: 'emp_01',
    displayName: '   ',
    department: 'HP 3D Labs',
    themeMode: 'system',
    activeMaterialId: 'HP-PA12-MJF',
  });
  assert.equal(sanitized.displayName, 'HP Employee');
  assert.equal(sanitized.activeMaterialId, 'hp-pa12-mjf');
});

test('firestore.rules file contains global default-deny and verified-user write guards', () => {
  const rulesPath = fs.existsSync('firestore.rules') ? 'firestore.rules' : 'DRAFT_firestore.rules';
  const rules = fs.readFileSync(rulesPath, 'utf-8');
  assert.ok(rules.includes('allow read, write: if false;'));
  assert.ok(rules.includes('email_verified == true'));
  assert.ok(rules.includes('allow list: if false;'));
});
