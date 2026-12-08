// zeerp — Komponen Tugas (Order Tasks)
// Route (DAFTAR di app.routes, JANGAN buat file routes di sini):
//   path: 'operasional/tugas'
//   guard: admin, manager, merchandiser, ppic, warehouse, fg, cutting, produksi, qc
//   (viewer TIDAK boleh membuka menu ini)
//
// PRASYARAT sebelum komponen ini dipasang:
//   1) Jalankan SQL 019 (019-ppic-tugas.sql) di Supabase — tabel order_tasks
//      & task_replies + role 'ppic' + RLS-nya.
//   2) Tambah 'ppic' ke union Role di src/app/profile.service.ts
//      (type Role = 'admin' | 'manager' | 'merchandiser' | 'ppic' | ...),
//      DAN masukkan 'ppic' ke isReadOnly (seperti merchandiser). PPIC
//      memang read-only di semua menu KECUALI Order/Style + Tugas —
//      tombol tulis di ketiga halaman itu dikecualikan lewat CSS
//      (.orders-page/.style-bom-page/.tasks-page di shell.scss) dan
//      di-gate canAccess di template. Kalau 'ppic' TIDAK masuk isReadOnly,
//      tombol tulis di SEMUA halaman lain ikut tampil (RLS memang akan
//      menolak simpan-nya, tapi tampilannya salah). Tanpa langkah ini,
//      `canAccess(['admin', 'ppic'])` di bawah gagal type-check saat
//      `ng build` (esbuild parse tetap lolos).
//   3) Tambah menu "Tugas" di sidebar + route di app.routes (tugas wiring,
//      bukan bagian file ini).
//
// CATATAN DATA:
//   - Email pembuat tugas/balasan diambil dari tabel profiles (id -> email).
//     RLS profiles hanya mengizinkan baca baris sendiri (kecuali admin),
//     jadi untuk user non-admin, email yang tampil hanya miliknya sendiri;
//     pembuat lain tampil sebagai dibuat_oleh (uuid dipendekkan).
//     dibuat_oleh di order_tasks/task_replies TIDAK punya FK ke profiles,
//     jadi tidak bisa di-join lewat PostgREST embed — diambil terpisah.
//   - Filter departemen untuk user departemen dilakukan client-side
//     (filteredTasks): role warehouse/cutting/produksi/qc/fg hanya melihat
//     tugas untuk departemennya sendiri. RLS di DB sudah membatasi hal yang
//     sama untuk baca/tulis; filter ini hanya soal tampilan.
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';

type Departemen = 'warehouse' | 'cutting' | 'produksi' | 'qc' | 'fg';
type StatusTugas = 'baru' | 'dikerjakan' | 'selesai';

interface OrderRef {
  id: string;
  no_order: string;
  styles: { kode: string; nama: string } | null;
}

interface OrderTask {
  id: string;
  order_id: string;
  departemen: Departemen;
  judul: string;
  isi: string | null;
  status: StatusTugas;
  dibuat_oleh: string | null;
  created_at: string;
  updated_at: string;
  dibaca: boolean | null;
  orders: { no_order: string } | null;
}

interface TaskReply {
  id: string;
  task_id: string;
  dibuat_oleh: string | null;
  isi: string;
  created_at: string;
}

const DEPARTEMEN_OPTIONS: { value: Departemen; label: string }[] = [
  { value: 'warehouse', label: 'Gudang Bahan' },
  { value: 'cutting', label: 'Cutting' },
  { value: 'produksi', label: 'Produksi' },
  { value: 'qc', label: 'Finishing & QC' },
  { value: 'fg', label: 'Gudang FG' },
];

const STATUS_OPTIONS: { value: StatusTugas; label: string }[] = [
  { value: 'baru', label: 'Baru' },
  { value: 'dikerjakan', label: 'Dikerjakan' },
  { value: 'selesai', label: 'Selesai' },
];

@Component({
  imports: [Loader],
  selector: 'app-order-tasks',
  styleUrl: './order-tasks.scss',
  templateUrl: './order-tasks.html',
})
export class OrderTasks implements OnInit {
  profile = inject(ProfileService);
  private route = inject(ActivatedRoute);
  tasks = signal<OrderTask[]>([]);
  replies = signal<Record<string, TaskReply[]>>({});
  orders = signal<OrderRef[]>([]);
  profilesById = signal<Map<string, string>>(new Map());
  loading = signal(true);
  errorMsg = signal('');

  showForm = signal(false);
  saving = signal(false);
  taskToDelete = signal<OrderTask | null>(null);
  deleting = signal(false);
  expandedId = signal<string | null>(null);
  detailView = signal(false);

  selectedTask = computed(
    () => this.tasks().find((t) => t.id === this.expandedId()) ?? null,
  );
  loadingReplies = signal(false);
  sendingReply = signal(false);
  changingStatusId = signal<string | null>(null);

  fOrderId = signal('');
  fDepartemen = signal('');
  fJudul = signal('');
  fIsi = signal('');
  fBalasan = signal('');

  filOrderId = signal('');
  filDepartemen = signal('');
  filStatus = signal('');

  // Pencarian order (dropdown bisa dicari): ketik no order / kode / nama style.
  fOrderQuery = signal('');
  fOrderOpen = signal(false);
  filOrderQuery = signal('');
  filOrderOpen = signal(false);

  departemenOptions = DEPARTEMEN_OPTIONS;
  statusOptions = STATUS_OPTIONS;

  // Role departemen hanya melihat tugas untuk departemennya sendiri.
  // ppic / admin / manager / merchandiser melihat semua tugas.
  filteredTasks = computed(() => {
    const role = this.profile.role();
    const deptRoles: string[] = ['warehouse', 'cutting', 'produksi', 'qc', 'fg'];
    let list = this.tasks();
    if (role !== null && deptRoles.includes(role)) {
      list = list.filter((t) => t.departemen === role);
    }
    const orderId = this.filOrderId();
    const dept = this.filDepartemen();
    const status = this.filStatus();
    if (orderId) list = list.filter((t) => t.order_id === orderId);
    if (dept) list = list.filter((t) => t.departemen === dept);
    if (status) list = list.filter((t) => t.status === status);
    return list;
  });

  // Opsi order yang cocok dengan kata kunci (no order, kode/nama style).
  formOrderOptions = computed(() => this.filterOrders(this.fOrderQuery()));
  filterOrderOptions = computed(() => this.filterOrders(this.filOrderQuery()));

  private filterOrders(q: string): OrderRef[] {
    const key = q.trim().toLowerCase();
    if (!key) return this.orders();
    return this.orders().filter((o) => {
      const label = `${o.no_order} ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}`.toLowerCase();
      return label.includes(key);
    });
  }

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
    // Deep-link dari lonceng notifikasi (?tugas=<id>): buka detail tugas itu
    // dan tandai dibaca bila role ini adalah departemen tujuan. Berlangganan
    // queryParamMap supaya klik notifikasi saat sudah di halaman Tugas pun
    // tetap membuka tugas yang dimaksud (komponen tidak dibuat ulang).
    this.route.queryParamMap.subscribe((params) => {
      const tugasId = params.get('tugas');
      if (!tugasId) return;
      const task = this.tasks().find((t) => t.id === tugasId);
      if (!task) return;
      // Pastikan tugas terlihat (hapus filter yang menyembunyikannya).
      this.filOrderId.set('');
      this.filDepartemen.set('');
      this.filStatus.set('');
      this.expandedId.set(task.id);
      this.detailView.set(true);
      this.showForm.set(false);
      this.fBalasan.set('');
      if (!this.replies()[task.id]) void this.loadReplies(task.id);
      void this.markAsRead(task);
      void this.markRepliesRead(task.id);
    });
  }

  async loadData() {
    const [tasksRes, ordersRes, profilesRes] = await Promise.all([
      supabase
        .from('order_tasks')
        .select('*, orders(no_order)')
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, no_order, styles(kode, nama)')
        .order('no_order', { ascending: false }),
      supabase.from('profiles').select('id, email'),
    ]);

    const firstError = tasksRes.error ?? ordersRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }
    // profiles boleh gagal sebagian (RLS): abaikan, nama pembuat fallback ke uuid.
    if (!profilesRes.error && profilesRes.data) {
      const map = new Map<string, string>();
      for (const p of profilesRes.data as { id: string; email: string }[]) {
        map.set(p.id, p.email);
      }
      this.profilesById.set(map);
    }

    this.tasks.set((tasksRes.data ?? []) as OrderTask[]);
    this.orders.set(((ordersRes.data ?? []) as unknown) as OrderRef[]);
  }

  async loadReplies(taskId: string) {
    this.loadingReplies.set(true);
    const { data, error } = await supabase
      .from('task_replies')
      .select('*')
      .eq('task_id', taskId)
      .order('created_at', { ascending: true });
    this.loadingReplies.set(false);
    if (error) {
      this.errorMsg.set('Gagal memuat balasan: ' + error.message);
      return;
    }
    this.replies.update((all) => ({ ...all, [taskId]: (data ?? []) as TaskReply[] }));
  }

  toggleForm() {
    this.showForm.set(!this.showForm());
  }

  resetForm() {
    this.fOrderId.set('');
    this.fOrderQuery.set('');
    this.fDepartemen.set('');
    this.fJudul.set('');
    this.fIsi.set('');
  }

  cancelForm() {
    this.resetForm();
    this.showForm.set(false);
  }

  /** Tandai tugas sudah dibaca — hanya bila role ini adalah departemen
      tujuan tugas itu (PPIC/admin tidak menandai baca untuk departemen). */
  private async markAsRead(task: OrderTask) {
    const role = this.profile.role();
    if (role !== task.departemen || task.dibaca) return;
    const { error } = await supabase
      .from('order_tasks')
      .update({ dibaca: true, dibaca_pada: new Date().toISOString() })
      .eq('id', task.id);
    if (!error) {
      this.tasks.update((all) =>
        all.map((t) => (t.id === task.id ? { ...t, dibaca: true } : t)),
      );
    }
  }

  /** Tandai balasan tugas sudah dibaca PPIC/admin — hanya bila role ini
      ppic/admin. Dipanggil saat detail tugas dibuka. */
  private async markRepliesRead(taskId: string) {
    const role = this.profile.role();
    if (role !== 'ppic' && role !== 'admin') return;
    await supabase
      .from('task_replies')
      .update({ dibaca_ppic: true })
      .eq('task_id', taskId);
  }

  // --- Dropdown order yang bisa dicari (form + filter) ---
  onFormOrderInput(value: string) {
    this.fOrderQuery.set(value);
    this.fOrderOpen.set(true);
    if (!value.trim()) this.fOrderId.set('');
  }

  selectFormOrder(id: string) {
    this.fOrderId.set(id);
    const o = this.orders().find((x) => x.id === id);
    this.fOrderQuery.set(
      o ? `${o.no_order} — ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}`.trim() : '',
    );
    this.fOrderOpen.set(false);
  }

  clearFormOrder() {
    this.fOrderId.set('');
    this.fOrderQuery.set('');
    this.fOrderOpen.set(true);
  }

  closeFormOrderSoon() {
    // Tutup setelah klik opsi sempat jalan (blur terjadi sebelum click).
    setTimeout(() => this.fOrderOpen.set(false), 150);
  }

  onFilterOrderInput(value: string) {
    this.filOrderQuery.set(value);
    this.filOrderOpen.set(true);
    if (!value.trim()) this.filOrderId.set('');
  }

  selectFilterOrder(id: string) {
    this.filOrderId.set(id);
    const o = this.orders().find((x) => x.id === id);
    this.filOrderQuery.set(
      o ? `${o.no_order} — ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}`.trim() : '',
    );
    this.filOrderOpen.set(false);
  }

  clearFilterOrder() {
    this.filOrderId.set('');
    this.filOrderQuery.set('');
    this.filOrderOpen.set(true);
  }

  closeFilterOrderSoon() {
    setTimeout(() => this.filOrderOpen.set(false), 150);
  }

  async addTask() {
    const orderId = this.fOrderId();
    const departemen = this.fDepartemen();
    const judul = this.fJudul().trim();
    if (!orderId || !departemen || !judul) return;

    this.saving.set(true);
    const { error } = await supabase.from('order_tasks').insert({
      order_id: orderId,
      departemen,
      judul,
      isi: this.fIsi().trim() || null,
    });
    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menyimpan tugas: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.resetForm();
    this.showForm.set(false);
    await this.loadData();
  }

  openDetail(task: OrderTask) {
    this.expandedId.set(task.id);
    this.detailView.set(true);
    this.fBalasan.set('');
    if (!this.replies()[task.id]) {
      void this.loadReplies(task.id);
    }
    void this.markAsRead(task);
    void this.markRepliesRead(task.id);
  }

  exitDetail() {
    this.detailView.set(false);
    this.expandedId.set(null);
    this.fBalasan.set('');
  }

  async sendReply(task: OrderTask) {
    const isi = this.fBalasan().trim();
    if (!isi) return;

    this.sendingReply.set(true);
    const { error } = await supabase.from('task_replies').insert({
      task_id: task.id,
      isi,
    });
    this.sendingReply.set(false);
    if (error) {
      this.errorMsg.set('Gagal mengirim balasan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.fBalasan.set('');
    await this.loadReplies(task.id);
  }

  // Tombol status berikutnya untuk tugas ini, atau null bila user ini
  // tidak boleh mengubah statusnya.
  statusAction(task: OrderTask): { label: string; next: StatusTugas } | null {
    const role = this.profile.role();
    const isPpicAdmin = role === 'ppic' || role === 'admin';
    const isDeptTujuan = role === task.departemen;
    if (!isPpicAdmin && !isDeptTujuan) return null;
    if (task.status === 'baru') return { label: 'Kerjakan', next: 'dikerjakan' };
    if (task.status === 'dikerjakan') return { label: 'Tandai Selesai', next: 'selesai' };
    // status 'selesai': hanya ppic/admin yang boleh membuka lagi.
    if (isPpicAdmin) return { label: 'Buka Lagi', next: 'baru' };
    return null;
  }

  async changeStatus(task: OrderTask) {
    const action = this.statusAction(task);
    if (!action) return;

    this.changingStatusId.set(task.id);
    const { error } = await supabase
      .from('order_tasks')
      .update({ status: action.next, updated_at: new Date().toISOString() })
      .eq('id', task.id);
    this.changingStatusId.set(null);
    if (error) {
      this.errorMsg.set('Gagal mengubah status: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    await this.loadData();
  }

  askDelete(task: OrderTask) {
    this.taskToDelete.set(task);
  }

  cancelDelete() {
    this.taskToDelete.set(null);
  }

  async confirmDelete() {
    const task = this.taskToDelete();
    if (!task) return;

    this.deleting.set(true);
    const { error } = await supabase.from('order_tasks').delete().eq('id', task.id);
    this.deleting.set(false);
    this.taskToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus tugas: ' + error.message);
      return;
    }
    if (this.expandedId() === task.id) this.exitDetail();
    this.errorMsg.set('');
    await this.loadData();
  }

  labelDepartemen(d: string): string {
    return DEPARTEMEN_OPTIONS.find((o) => o.value === d)?.label ?? d;
  }

  labelStatus(s: string): string {
    return STATUS_OPTIONS.find((o) => o.value === s)?.label ?? s;
  }

  orderLabel(task: OrderTask): string {
    const noOrder = task.orders?.no_order ?? '-';
    const order = this.orders().find((o) => o.id === task.order_id);
    const style = order?.styles ? `${order.styles.kode} ${order.styles.nama}` : '';
    return style ? `${noOrder} — ${style}` : noOrder;
  }

  creatorName(userId: string | null): string {
    if (!userId) return '-';
    const email = this.profilesById().get(userId);
    if (email) return email;
    return userId.slice(0, 8) + '…';
  }

  formatDateTime(d: string | null): string {
    if (!d) return '-';
    return new Date(d).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}