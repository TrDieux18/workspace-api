import { SetMetadata } from '@nestjs/common';
import { UserRole } from '@prisma/client';

export const ROLES_KEY = 'roles';

/** Restricts route access to users whose system role is in `roles`. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);
