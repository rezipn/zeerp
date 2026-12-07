// zeerp — Lonceng notifikasi tugas PPIC
// Dipasang di Shell: baris penuh di sidebar + ikon saja di topbar mobile.
// Menampilkan DUA hal:
//   (1) tugas PPIC yang BELUM DIBACA departemen tujuan (SQL 020), dan
//   (2) BALASAN baru dari departemen untuk PPIC/admin (SQL 021).
//
// CARA KERJA:
//   - Tugas belum dibaca: order_tasks.dibaca = false DAN status != 'selesai'.
//     Role departemen (warehouse/cutting/produksi/qc/fg) hanya melihat
//     tugas untuk departemennya sendiri. admin/manager/merchandiser/ppic
//     melihat SEMUA tugas yang belum dibaca (pengawasan: PPIC bisa melihat
//     tugas mana yang belum dibaca departemen).
//   - Balasan baru: task_replies.dibaca_ppic = false, kecuali balasan yang
//     ditulis sendiri. Hanya PPIC/admin yang melihatnya. Balasan ditandai
//     dibaca saat PPIC/admin membuka detail tugasnya di halaman Tugas,
//     mengklik item balasannya, atau "Tandai semua dibaca".
//   - "Tandai semua dibaca": departemen menandai TUGAS-nya dibaca;
//     PPIC/admin menandai BALASAN-nya dibaca. PPIC/admin TIDAK pernah
//     menandai tugas dibaca atas nama departemen (itu akan salah — tugas
//     harus tetap "belum dibaca" sampai departemen tujuan sendiri yang
//     membukanya).
//   - task_replies tetap tidak bisa diubah isinya: policy update hanya
//     ppic/admin + trigger trg_jaga_balasan_tetap menolak perubahan kolom
//     selain dibaca_ppic (SQL 021, jejak komentar tetap utuh seperti SQL 019).
//   - Refresh: polling 60 detik + saat dropdown dibuka + saat role selesai
//     dimuat + saat pindah halaman. Bonus realtime INSERT order_tasks dan
//     task_replies; bila realtime tidak aktif, polling tetap memperbarui.
//   - Manager/merchandiser hanya melihat daftar tugas (tidak bisa menandai
//     dibaca — RLS update order_tasks hanya ppic/admin/departemen tujuan).
import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { supabase } from '../supabase';
import { ProfileService } from '../profile.service';

interface NotifTugas {
  id: string;
  order_id: string;
  departemen: string;
  judul: string;
  isi: string | null;
  status: string;
  created_at: string;
  orders: { no_order: string } | null;
}

interface NotifBalasan {
  id: string;
  task_id: string;
  isi: string;
  dibuat_oleh: string | null;
  created_at: string;
  order_tasks: {
    id: string;
    judul: string;
    departemen: string;
    orders: { no_order: string } | null;
  } | null;
}

const DEPT_LABEL: Record<string, string> = {
  warehouse: 'Gudang Bahan',
  cutting: 'Cutting',
  produksi: 'Produksi',
  qc: 'Finishing & QC',
  fg: 'Gudang FG',
};

const DEPT_ROLES = ['warehouse', 'cutting', 'produksi', 'qc', 'fg'];

@Component({
  imports: [RouterLink],
  selector: 'app-notifications',
  styleUrl: './notifications.scss',
  templateUrl: './notifications.html',
})
export class Notifications implements OnInit, OnDestroy {
  private router = inject(Router);
  private el = inject(ElementRef);
  profile = inject(ProfileService);

  /** compact = true: hanya ikon lonceng + badge (untuk topbar mobile). */
  compact = input(false);

  open = signal(false);
  items = signal<NotifTugas[]>([]);
  replies = signal<NotifBalasan[]>([]);
  private timer: ReturnType<typeof setInterval> | null = null;
  private channel: ReturnType<typeof supabase.channel> | null = null;
  private navSub: { unsubscribe(): void } | null = null;
  private roleRetries = 0;

  unreadCount = computed(() => this.items().length + this.replies().length);

  isDept = computed(() => {
    const role = this.profile.role();
    return role !== null && DEPT_ROLES.includes(role);
  });

  /** Ada yang bisa ditandai dibaca oleh role ini (tombol tampil). */
  showMarkAll = computed(() => {
    const role = this.profile.role();
    if (role === 'ppic' || role === 'admin') return this.replies().length > 0;
    if (role !== null && DEPT_ROLES.includes(role)) return this.items().length > 0;
    return false;
  });

  constructor() {
    // Muat ulang saat role selesai dimuat (null -> role) atau berubah.
    // (ngOnInit Shell memuat role secara async; lonceng bisa ter-init
    // sebelum role tersedia, jadi jangan hanya mengandalkan ngOnInit.)
    effect(() => {
      if (this.profile.role()) void this.refresh();
    });
  }

  async ngOnInit() {
    await this.refresh();
    this.timer = setInterval(() => void this.refresh(), 60000);
    // Perbarui angka setiap pindah halaman (mis. kembali dari halaman Tugas
    // setelah membaca) — pengaman bila realtime/polling telat.
    this.navSub = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) void this.refresh();
    });
    // Bonus realtime: tugas atau balasan baru langsung menambah angka.
    // Bila realtime tidak aktif, polling 60 dtk tetap memperbarui.
    this.channel = supabase
      .channel('notif-tugas')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'order_tasks' },
        () => void this.refresh(),
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'task_replies' },
        () => void this.refresh(),
      )
      .subscribe();
  }

  ngOnDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.navSub) this.navSub.unsubscribe();
    if (this.channel) void supabase.removeChannel(this.channel);
  }

  async refresh() {
    const role = this.profile.role();
    if (!role || role === 'viewer') {
      // Role belum dimuat (Shell memuatnya async) — coba lagi sebentar.
      // Dibatasi 5x supaya tidak berputar selamanya bila role gagal dimuat.
      if (!role && this.roleRetries < 5) {
        this.roleRetries++;
        setTimeout(() => void this.refresh(), 1000);
      }
      this.items.set([]);
      this.replies.set([]);
      return;
    }
    this.roleRetries = 0;
    let q = supabase
      .from('order_tasks')
      .select('id, order_id, departemen, judul, isi, status, created_at, orders(no_order)')
      .eq('dibaca', false)
      .neq('status', 'selesai')
      .order('created_at', { ascending: false })
      .limit(20);
    if (DEPT_ROLES.includes(role)) q = q.eq('departemen', role);
    const { data, error } = await q;
    if (!error && data) this.items.set(data as unknown as NotifTugas[]);

    // Balasan baru hanya untuk PPIC/admin (departemen tidak perlu
    // diberitahu soal balasan di tugasnya sendiri).
    if (role === 'ppic' || role === 'admin') {
      const { data: sess } = await supabase.auth.getSession();
      const uid = sess.session?.user.id ?? '';
      const { data: rep, error: repErr } = await supabase
        .from('task_replies')
        .select(
          'id, task_id, isi, dibuat_oleh, created_at, order_tasks!inner(id, judul, departemen, orders(no_order))',
        )
        .eq('dibaca_ppic', false)
        .neq('dibuat_oleh', uid)
        .order('created_at', { ascending: false })
        .limit(20);
      if (!repErr && rep) this.replies.set(rep as unknown as NotifBalasan[]);
    } else {
      this.replies.set([]);
    }
  }

  toggleOpen() {
    this.open.update((v) => !v);
    if (this.open()) void this.refresh();
  }

  close() {
    this.open.set(false);
  }

  /** Klik di luar panel menutupnya (panel tidak memakai backdrop karena
      backdrop-filter di sidebar membatasi posisi fixed). */
  @HostListener('document:click', ['$event'])
  onDocClick(event: MouseEvent) {
    if (this.open() && !this.el.nativeElement.contains(event.target as Node)) {
      this.close();
    }
  }

  labelDept(d: string): string {
    return DEPT_LABEL[d] ?? d;
  }

  formatWaktu(d: string): string {
    return new Date(d).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  /** Klik item tugas: buka halaman Tugas di tugas itu; tandai dibaca bila
      role ini adalah departemen tujuan. */
  async openTask(t: NotifTugas) {
    const role = this.profile.role();
    this.close();
    if (role === t.departemen) {
      await supabase
        .from('order_tasks')
        .update({ dibaca: true, dibaca_pada: new Date().toISOString() })
        .eq('id', t.id);
      this.items.update((all) => all.filter((x) => x.id !== t.id));
    }
    await this.router.navigate(['/operasional/tugas'], { queryParams: { tugas: t.id } });
  }

  /** Klik item balasan: buka tugasnya + tandai balasan tugas itu sudah
      dibaca (PPIC/admin). Halaman Tugas juga menandai saat detail dibuka. */
  async openReply(r: NotifBalasan) {
    this.close();
    await supabase
      .from('task_replies')
      .update({ dibaca_ppic: true })
      .eq('task_id', r.task_id);
    this.replies.update((all) => all.filter((x) => x.task_id !== r.task_id));
    await this.router.navigate(['/operasional/tugas'], { queryParams: { tugas: r.task_id } });
  }

  /** Tandai semua (dalam lingkup role ini) sudah dibaca.
      Departemen menandai TUGAS-nya; PPIC/admin menandai BALASAN-nya.
      PPIC/admin tidak menandai tugas dibaca atas nama departemen. */
  async markAllRead() {
    const role = this.profile.role();
    if (role === 'ppic' || role === 'admin') {
      const replyIds = this.replies().map((r) => r.id);
      if (replyIds.length === 0) return;
      const { error } = await supabase
        .from('task_replies')
        .update({ dibaca_ppic: true })
        .in('id', replyIds);
      if (!error) this.replies.set([]);
      return;
    }
    if (role === null || !DEPT_ROLES.includes(role)) return;
    const ids = this.items().map((t) => t.id);
    if (ids.length === 0) return;
    const { error } = await supabase
      .from('order_tasks')
      .update({ dibaca: true, dibaca_pada: new Date().toISOString() })
      .in('id', ids);
    if (!error) this.items.set([]);
  }
}