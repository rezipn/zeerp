import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ProfileService, Role } from './profile.service';

export function roleGuard(allowed: Role[]): CanActivateFn {
  return async () => {
    const router = inject(Router);
    const profile = inject(ProfileService);

    if (!profile.loaded()) {
      await profile.loadRole();
    }

    return profile.canAccess(allowed) ? true : router.createUrlTree(['/dashboard']);
  };
}
