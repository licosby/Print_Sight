export type ThemePreference = 'light' | 'dark' | 'system';

export interface EmployeePreferencesRecord {
  userId: string;
  displayName: string;
  department: string;
  themeMode: ThemePreference;
  activeMaterialId: string;
}

/**
 * Verbatim validation constants synchronized with firebase-blueprint.json & firestore.rules.
 */
export const PREFERENCES_CONSTRAINTS = {
  USER_ID_MAX_LEN: 128,
  USER_ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DISPLAY_NAME_MIN_LEN: 1,
  DISPLAY_NAME_MAX_LEN: 120,
  DEPARTMENT_MIN_LEN: 1,
  DEPARTMENT_MAX_LEN: 80,
  MATERIAL_ID_MIN_LEN: 2,
  MATERIAL_ID_MAX_LEN: 64,
  MATERIAL_ID_PATTERN: /^[a-z0-9-]+$/,
  ALLOWED_THEMES: ['light', 'dark', 'system'] as const,
  REQUIRED_KEYS: [
    'userId',
    'displayName',
    'department',
    'themeMode',
    'activeMaterialId',
    'createdAt',
    'updatedAt',
  ] as const,
} as const;

export function isValidThemePreference(val: unknown): val is ThemePreference {
  return (
    typeof val === 'string' &&
    (PREFERENCES_CONSTRAINTS.ALLOWED_THEMES as readonly string[]).includes(val)
  );
}

/**
 * Validates and sanitizes outgoing EmployeePreferences payloads before any Firestore mutation.
 */
export function sanitizeEmployeePreferences(input: EmployeePreferencesRecord): EmployeePreferencesRecord {
  const userId = input.userId.trim();
  if (
    userId.length < 1 ||
    userId.length > PREFERENCES_CONSTRAINTS.USER_ID_MAX_LEN ||
    !PREFERENCES_CONSTRAINTS.USER_ID_PATTERN.test(userId)
  ) {
    throw new Error('Invalid employee userId format.');
  }

  const displayName = (input.displayName.trim() || 'HP Employee').slice(
    0,
    PREFERENCES_CONSTRAINTS.DISPLAY_NAME_MAX_LEN
  );
  const department = (input.department.trim() || 'Additive Manufacturing').slice(
    0,
    PREFERENCES_CONSTRAINTS.DEPARTMENT_MAX_LEN
  );
  const themeMode: ThemePreference = isValidThemePreference(input.themeMode)
    ? input.themeMode
    : 'light';

  const rawMaterial = input.activeMaterialId.trim().toLowerCase();
  const activeMaterialId =
    rawMaterial.length >= PREFERENCES_CONSTRAINTS.MATERIAL_ID_MIN_LEN &&
    rawMaterial.length <= PREFERENCES_CONSTRAINTS.MATERIAL_ID_MAX_LEN &&
    PREFERENCES_CONSTRAINTS.MATERIAL_ID_PATTERN.test(rawMaterial)
      ? rawMaterial
      : 'pla-standard';

  return {
    userId,
    displayName,
    department,
    themeMode,
    activeMaterialId,
  };
}

/**
 * Resolves a user's ThemePreference ('light' | 'dark' | 'system') into the concrete rendered theme.
 */
export function resolveEffectiveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean
): 'light' | 'dark' {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}
