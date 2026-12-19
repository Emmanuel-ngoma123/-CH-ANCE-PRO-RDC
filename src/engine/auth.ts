import type { UserRole } from '../types/domain';

export type Permission =
  | 'dashboard:read'
  | 'company:write'
  | 'obligations:write'
  | 'calculations:run'
  | 'declarations:write'
  | 'payments:write'
  | 'documents:write'
  | 'documents:read'
  | 'tasks:write'
  | 'reports:generate'
  | 'tax_rules:write'
  | 'periods:close'
  | 'users:manage'
  | 'backup:manage';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  admin: new Set<Permission>([
    'dashboard:read',
    'company:write',
    'obligations:write',
    'calculations:run',
    'declarations:write',
    'payments:write',
    'documents:write',
    'documents:read',
    'tasks:write',
    'reports:generate',
    'tax_rules:write',
    'periods:close',
    'users:manage',
    'backup:manage',
  ]),
  charge_fiscalite: new Set<Permission>([
    'dashboard:read',
    'company:write',
    'obligations:write',
    'calculations:run',
    'declarations:write',
    'payments:write',
    'documents:write',
    'documents:read',
    'tasks:write',
    'reports:generate',
    'tax_rules:write',
    'periods:close',
  ]),
  auditeur: new Set<Permission>([
    'dashboard:read',
    'documents:read',
    'reports:generate',
  ]),
  lecteur: new Set<Permission>([
    'dashboard:read',
    'documents:read',
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function assertPeriodMutable(periodStatus: 'ouverte' | 'cloturee', isRectificative = false): void {
  if (periodStatus === 'cloturee' && !isRectificative) {
    throw new Error(
      'Opération refusée : la période est clôturée. Les données clôturées ne peuvent pas être modifiées ni supprimées silencieusement (utilisez une déclaration rectificative).',
    );
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'Administrateur';
    case 'charge_fiscalite':
      return 'Chargé de fiscalité';
    case 'auditeur':
      return 'Auditeur';
    case 'lecteur':
      return 'Lecteur';
  }
}
