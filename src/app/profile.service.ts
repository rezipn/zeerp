import { Injectable, computed, signal } from '@angular/core';
import { supabase } from './supabase';

export type Role =
  | 'admin'
  | 'manager'
  | 'merchandiser'
  | 'warehouse'
  | 'fg'
  | 'cutting'
  | 'produksi'
  | 'qc'
  | 'viewer';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  role = signal<Role | null>(null);
  loaded = signal(false);

  isReadOnly = computed(
    () => this.role() === 'manager' || this.role() === 'merchandiser' || this.role() === 'viewer',
  );

  async loadRole(): Promise<Role | null> {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;

    if (!userId) {
      this.role.set(null);
      this.loaded.set(true);
      return null;
    }

    const { data, error } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', userId)
      .single();

    const role = !error && data ? (data.role as Role) : null;
    this.role.set(role);
    this.loaded.set(true);
    return role;
  }

  canAccess(allowed: Role[]): boolean {
    const r = this.role();
    return r !== null && allowed.includes(r);
  }
}