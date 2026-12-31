const innovationPermissions = [
  'innovation.read', 'innovation.ideas', 'innovation.vote', 'innovation.approve', 'innovation.develop',
  'innovation.budget', 'innovation.sprints', 'innovation.deploy', 'innovation.publish', 'innovation.finance',
] as const

export const permissions = [
  'workspace', 'dashboard.read',
  'missions.read', 'missions.write', 'missions.assign',
  'calendar.read', 'calendar.write',
  'clients.read', 'clients.write', 'projects.read', 'projects.write',
  'finances.read', 'finances.write', 'quotations.read', 'quotations.write',
  'documents.read', 'documents.write', 'team.read', 'team.write',
  'roles.write', 'reports.read', 'external.write',
  ...innovationPermissions,
] as const

export type PermissionKey = typeof permissions[number]
export const roleDefaults: { key: string; name: string; permissions: readonly PermissionKey[] }[] = [
  { key: 'PARTNER', name: 'Socio', permissions },
  { key: 'ADMIN', name: 'Administrador', permissions: permissions.filter((key) => key !== 'roles.write' && !key.startsWith('innovation.')) },
  {
    key: 'LEAD', name: 'Líder de proyecto', permissions: [
      'workspace', 'dashboard.read', 'missions.read', 'missions.write', 'missions.assign',
      'calendar.read', 'calendar.write', 'clients.read', 'projects.read', 'projects.write',
      'documents.read', 'documents.write', 'team.read',
    ],
  },
  {
    key: 'MEMBER', name: 'Colaborador', permissions: [
      'workspace', 'dashboard.read', 'missions.read', 'missions.write', 'calendar.read', 'calendar.write', 'projects.read', 'team.read',
    ],
  },
]
