import { Component, OnInit, computed, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { Role } from '../profile.service';

interface ProfileRow {
  id: string;
  email: string;
  nama: string | null;
  role: Role;
  created_at: string;
}

@Component({
  selector: 'app-user-management',
  imports: [Loader],
  styleUrl: './user-management.scss',
  templateUrl: './user-management.html',
})
export class UserManagement implements OnInit {
  loading = signal(true);
  errorMsg = signal('');
  profiles = signal<ProfileRow[]>([]);
  myId = signal('');
  savingId = signal('');

  selectedId = signal<string | null>(null);
selected = computed(() => this.profiles().find((p) => p.id === this.selectedId()) ?? null);

openDetail(p: ProfileRow) { this.selectedId.set(p.id); }
exitDetail() { this.selectedId.set(null); }
roleLabel(role: Role): string { return this.roles.find((r) => r.value === role)?.label ?? role; }

  // Filter daftar user
q = signal('');
fRoleFilter = signal('');

filteredProfiles = computed(() => {
  const k = this.q().trim().toLowerCase();
  const r = this.fRoleFilter();
  return this.profiles().filter((p) => {
    if (r && p.role !== r) return false;
    if (!k) return true;
    const label = this.roles.find((x) => x.value === p.role)?.label ?? p.role;
    const teks = `${p.email} ${p.nama ?? ''} ${p.role} ${label}`.toLowerCase();
    return teks.includes(k);
  });
});

resetFilter() {
  this.q.set('');
  this.fRoleFilter.set('');
}

roles: { value: Role; label: string }[] = [
  { value: 'admin', label: 'Admin (IT)' },
  { value: 'manager', label: 'Manager' },
  { value: 'merchandiser', label: 'Merchandiser / PPIC' },
  { value: 'ppic', label: 'PPIC' },
  { value: 'warehouse', label: 'Warehouse (Bahan)' },
  { value: 'fg', label: 'Gudang FG' },
  { value: 'cutting', label: 'Cutting' },
  { value: 'produksi', label: 'Produksi' },
  { value: 'qc', label: 'QC' },
  { value: 'viewer', label: 'Viewer' },
];

  async ngOnInit() {
    const { data: sessionData } = await supabase.auth.getSession();
    this.myId.set(sessionData.session?.user.id ?? '');
    await this.load();
  }

  async load() {
    this.loading.set(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, nama, role, created_at')
      .order('created_at', { ascending: true });

    if (error) {
      this.errorMsg.set('Gagal memuat daftar user: ' + error.message);
    } else {
      this.profiles.set((data ?? []) as ProfileRow[]);
    }
    this.loading.set(false);
  }

  async onRoleChange(row: ProfileRow, event: Event) {
    const newRole = (event.target as HTMLSelectElement).value as Role;
    if (newRole === row.role) return;

    this.savingId.set(row.id);
    const { error } = await supabase.from('profiles').update({ role: newRole }).eq('id', row.id);

    if (error) {
      this.errorMsg.set('Gagal mengubah role: ' + error.message);
      await this.load();
    } else {
      this.profiles.update((list) =>
        list.map((p) => (p.id === row.id ? { ...p, role: newRole } : p)),
      );
    }
    this.savingId.set('');
  }

  async onNamaBlur(row: ProfileRow, event: Event) {
    const nama = (event.target as HTMLInputElement).value.trim();
    if (nama === (row.nama ?? '')) return;

    const { error } = await supabase
      .from('profiles')
      .update({ nama: nama || null })
      .eq('id', row.id);

    if (error) {
      this.errorMsg.set('Gagal menyimpan nama: ' + error.message);
    } else {
      this.profiles.update((list) =>
        list.map((p) => (p.id === row.id ? { ...p, nama: nama || null } : p)),
      );
    }
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
}