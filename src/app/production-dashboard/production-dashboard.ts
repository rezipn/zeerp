// Dashboard Produksi — zeerp (garment ERP, Angular + Supabase)
// ============================================================
// ROUTE — daftarkan di src/app/app.routes.ts (JANGAN buat file routes di sini),
// di bawah Shell (authGuard), seperti menu operasional lain:
//
//   { path: 'operasional/dashboard-produksi', component: ProductionDashboard,
//     canActivate: [roleGuard(['admin', 'manager', 'ppic'])] },
//
//   + tambahkan menu di sidebar (Shell) bila sudah waktunya.
//
// CATATAN — role 'ppic' BARU, belum ada di repo saat file ini ditulis:
//   1. Tambahkan 'ppic' ke union Role di src/app/profile.service.ts
//      (saat ini hanya admin | manager | merchandiser | warehouse | fg |
//      cutting | produksi | qc | viewer). Sampai itu dilakukan, komponen ini
//      membandingkan role sebagai string (lihat canView) supaya tetap
//      terkompilasi.
//   2. Daftarkan guard route di atas.
//   3. Tambahkan 'ppic' ke policy SELECT production_daily & production_hourly
//      di sql/018-produksi-per-jam.sql (saat ini hanya admin, manager,
//      merchandiser, produksi, qc) — tanpa ini akun ppic membaca data KOSONG
//      karena RLS, padahal guard route sudah mengizinkan masuk halaman.
//   4. Bila ppic memang pengganti merchandiser/PPIC (bukan role tambahan),
//      samakan juga daftar role ppic di menu lain yang memakai merchandiser.
//
// DEPENDENSI BARU — hanya satu: SheetJS untuk Export XLSX.
//   npm install xlsx
// Tanpa ECharts: hanya tabel + progress bar CSS.
//
// SUMBER ANGKA — satu sumber saja (daily + hourly), lihat komentar di
// totalJadi() dan lineRows().
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';

interface OrderRef {
  id: string;
  no_order: string;
  qty_order: number;
  status: string;
  target_selesai: string | null;
  created_at: string;
  styles: { kode: string; nama: string } | null;
  buyers: { nama: string } | null;
}

interface LineRef {
  id: string;
  nama: string;
  urutan: number;
}

interface DailyRef {
  id: string;
  order_id: string | null;
  line_id: string;
  target_per_day: number | null;
  status: string;
}

interface HourlyRef {
  daily_id: string;
  qty: number;
}

interface ExportDailyRef {
  id: string;
  tanggal: string;
  line_id: string;
  order_id: string | null;
  warna: string | null;
  mp: number;
  jam_kerja: number;
  target_per_day: number | null;
  smv_snapshot: number | null;
  orders: {
    no_order: string;
    qty_order: number;
    status: string;
    styles: { kode: string; nama: string } | null;
    buyers: { nama: string } | null;
  } | null;
  lines: { nama: string; urutan: number } | null;
}

interface StageRow {
  nama: string;
  qty: number;
  persen: number; // 0..1+
  antre: number; // pcs menunggu dari tahap sebelumnya
  terakhir: string | null; // tanggal aktivitas terakhir
  hariSejak: number | null;
  status: 'Selesai' | 'Berjalan' | 'Tertinggal' | 'Macet' | 'Belum mulai';
  catatan: string;
}


type StatusPace = 'Mendahului' | 'Tepat' | 'Tertinggal' | '-';
type StatusLine = 'Tercapai' | 'Tertinggal' | 'Belum jalan';

interface OrderSummary {
  order: OrderRef;
  qty: number;
  jadi: number;
  progres: number; // 0..1 (bisa > 1 bila overproduksi)
  deadline: string | null;
  sisaHari: number | null; // negatif = telat
  sisaHariLabel: string;
  harapan: number | null; // harapan hari ini (pcs), null bila tanpa deadline
  selisihPace: number | null; // aktual − harapan
  statusPace: StatusPace;
}

interface LineRow {
  lineId: string;
  lineNama: string;
  target: number;
  aktual: number;
  selisih: number;
  status: StatusLine;
}

@Component({
  imports: [Loader],
  selector: 'app-production-dashboard',
  styleUrl: './production-dashboard.scss',
  templateUrl: './production-dashboard.html',
})
export class ProductionDashboard implements OnInit {
  profile = inject(ProfileService);

  orders = signal<OrderRef[]>([]);
  lines = signal<LineRef[]>([]);
  dailyRows = signal<DailyRef[]>([]);
  hourlyRows = signal<HourlyRef[]>([]);
  loading = signal(true);
  errorMsg = signal('');
  selectedOrderId = signal('');
  detailView = signal(false);
  stageRows = signal<StageRow[]>([]);
stageLoading = signal(false);

  // Periode export Excel (default: tanggal 1 bulan ini s.d. hari ini).
  expDari = signal(new Date().toLocaleDateString('en-CA').slice(0, 8) + '01');
  expSampai = signal(new Date().toLocaleDateString('en-CA'));
  exporting = signal(false);

  // Pencarian order di pemilih order (ketik no order / kode / nama style / buyer).
  orderQuery = signal('');
  orderOpen = signal(false);

  // Role 'ppic' belum ada di union Role profile.service.ts (lihat komentar
  // atas file) — bandingkan sebagai string supaya file ini tetap terkompilasi
  // sebelum union Role diperbarui. Setelah 'ppic' ditambahkan ke union,
  // boleh diganti this.profile.canAccess(['admin', 'manager', 'ppic']).
  canView = computed(() => ['admin', 'manager', 'ppic'].includes(this.profile.role() ?? ''));

  /** Hari ini, 'YYYY-MM-DD' (dipakai untuk pace, sisa hari, nama file). */
  private todayKey = new Date().toLocaleDateString('en-CA');

  hideSelesai = signal(false);
/** Semua order tampil; centang toggle untuk menyembunyikan yang Selesai. */
activeOrders = computed(() =>
  this.hideSelesai() ? this.orders().filter((o) => o.status !== 'Selesai') : this.orders(),
);

  selectedOrder = computed(
    () =>
      this.activeOrders().find((o) => o.id === this.selectedOrderId()) ??
      this.activeOrders()[0] ??
      null,
  );

  selectedSummary = computed(() => {
    const o = this.selectedOrder();
    return o ? this.summaryOf(o) : null;
  });

  /** Opsi order yang cocok dengan kata kunci pemilih order. */
  orderOptions = computed(() => {
    const key = this.orderQuery().trim().toLowerCase();
    if (!key) return this.activeOrders();
    return this.activeOrders().filter((o) => {
      const label =
        `${o.no_order} ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''} ${o.buyers?.nama ?? ''}`.toLowerCase();
      return label.includes(key);
    });
  });

  /** Total qty jadi SEMUA order aktif (ringkasan kecil di atas dropdown). */
  totalJadiAktif = computed(() =>
    this.activeOrders().reduce((s, o) => s + this.totalJadi(o.id), 0),
  );

  /** Line 1–6 dari master lines; bila master kosong, tampilkan 1–6 generik. */
  lineList = computed<LineRef[]>(() => {
    const ls = this.lines();
    if (ls.length > 0) return ls;
    return [1, 2, 3, 4, 5, 6].map((n) => ({ id: '', nama: String(n), urutan: n }));
  });

  /** Sum qty per jam per baris harian (pola production-hourly: hourlyOf/totalOf). */
  hourlyByDaily = computed(() => {
    const map = new Map<string, number>();
    for (const h of this.hourlyRows()) {
      map.set(h.daily_id, (map.get(h.daily_id) ?? 0) + Number(h.qty));
    }
    return map;
  });

  outputOfDaily(dailyId: string): number {
    return this.hourlyByDaily().get(dailyId) ?? 0;
  }

  // --- Total Jadi -------------------------------------------------------
  // SUMBER Total Jadi per order = sum production_hourly.qty atas SEMUA
  // production_daily order itu yang status = 'tutup'.
  //
  // Ini SAMA DENGAN sum production_batches.qty_selesai hasil Tutup Hari:
  // setiap Tutup Hari mem-posting satu production_batch sebesar total hari
  // itu (lihat production-hourly.ts, Tutup Hari). Tapi sumber yang dipakai
  // di sini HANYA daily + hourly, bukan production_batches, supaya angka
  // per-line dan angka order selalu berdamai — satu sumber, tidak ada
  // selisih pembulatan/sumber ganda antara tabel per-line dan kartu order.
  //
  // Kolom Aktual di tabel per-line memakai sumber yang SAMA (hanya baris
  // 'tutup'), sehingga sum Aktual per-line = Total Jadi — selalu berdamai.
  // Output baris 'draft' (hari berjalan yang belum Tutup Hari) belum
  // dihitung sebagai "jadi" sampai diposting lewat Tutup Hari.
  totalJadi(orderId: string): number {
    let total = 0;
    for (const d of this.dailyRows()) {
      if (d.order_id !== orderId || d.status !== 'tutup') continue;
      total += this.outputOfDaily(d.id);
    }
    return total;
  }

  // --- Tabel per Line ---------------------------------------------------
  // Target = sum target_per_day production_daily order itu + line itu yang
  // status = 'tutup' (null dihitung 0; tidak ada fallback rumus seperti
  // targetOf() di production-hourly — target kosong berarti 0 di sini).
  // Aktual = sum production_hourly.qty untuk daily rows order + line itu
  // yang status = 'tutup' — sumber sama dengan totalJadi(), jadi jumlah
  // Aktual semua line selalu sama dengan Total Jadi di kartu order.
  // Status: 'Belum jalan' bila tidak ada baris daily untuk line itu,
  // 'Tertinggal' bila aktual < target, selain itu 'Tercapai'.
  lineRows(orderId: string): LineRow[] {
    return this.lineList().map((line) => {
      const rows = this.dailyRows().filter(
        (d) => d.order_id === orderId && d.line_id === line.id && d.status === 'tutup',
      );
      const target = rows.reduce((s, d) => s + Number(d.target_per_day ?? 0), 0);
      let aktual = 0;
      for (const d of rows) aktual += this.outputOfDaily(d.id);
      const selisih = aktual - target;
      const status: StatusLine =
        rows.length === 0 ? 'Belum jalan' : aktual < target ? 'Tertinggal' : 'Tercapai';
      return { lineId: line.id, lineNama: line.nama, target, aktual, selisih, status };
    });
  }

  // --- Ringkasan per order + pace ---------------------------------------
  // Pace: harapan hari ini = qty_order × (hari berjalan ÷ total hari periode).
  // Periode = tanggal created_at order s.d. target_selesai. Hari berjalan =
  // hari ini − created_at, di-clamp 0..total hari. Bila target_selesai kosong,
  // pace tampil '-'. Bila total hari = 0 (deadline hari yang sama dengan
  // created_at), harapan = seluruh qty_order.
  //
  // AMBANG TOLERANSI PACE yang dipakai: max(2% dari qty_order, 2 pcs).
  //   selisih > +ambang  → 'Mendahului'
  //   |selisih| ≤ ambang → 'Tepat'
  //   selisih < −ambang  → 'Tertinggal'
  // Ambang ganda supaya order kecil (mis. qty 20) tidak langsung
  // 'Tertinggal' hanya karena selisih 1 pcs, dan order besar (mis. qty
  // 10.000) tidak 'Tepat' padahal selisihnya sudah ratusan pcs.
  summaryOf(o: OrderRef): OrderSummary {
    const qty = Number(o.qty_order) || 0;
    const jadi = this.totalJadi(o.id);
    const progres = qty > 0 ? jadi / qty : 0;
    const deadline = o.target_selesai;
    const sisaHari = deadline ? this.daysBetween(this.todayKey, deadline) : null;
    const sisaHariLabel =
      sisaHari === null
        ? '-'
        : sisaHari === 0
          ? 'Hari ini'
          : sisaHari > 0
            ? `${sisaHari} hari lagi`
            : `Telat ${-sisaHari} hari`;

    let harapan: number | null = null;
    let selisihPace: number | null = null;
    let statusPace: StatusPace = '-';
    if (deadline) {
      const awal = (o.created_at ?? '').slice(0, 10);
      const totalHari = Math.max(0, this.daysBetween(awal, deadline));
      const berjalan = Math.min(Math.max(0, this.daysBetween(awal, this.todayKey)), totalHari);
      harapan = totalHari === 0 ? qty : Math.round((qty * berjalan) / totalHari);
      selisihPace = jadi - harapan;
      const ambang = Math.max(qty * 0.02, 2);
      statusPace =
        selisihPace > ambang ? 'Mendahului' : selisihPace < -ambang ? 'Tertinggal' : 'Tepat';
    }

    return { order: o, qty, jadi, progres, deadline, sisaHari, sisaHariLabel, harapan, selisihPace, statusPace };
  }

  private daysBetween(a: string, b: string): number {
    const ms = new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime();
    return Math.round(ms / 86400000);
  }

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [ordersRes, linesRes] = await Promise.all([
      supabase
        .from('orders')
        .select('id, no_order, qty_order, status, target_selesai, created_at, styles(kode, nama), buyers(nama)')
        .order('created_at', { ascending: false }),
      supabase.from('lines').select('id, nama, urutan').eq('aktif', true).order('urutan'),
    ]);

    if (ordersRes.error || linesRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' + (ordersRes.error?.message ?? linesRes.error?.message),
      );
      return;
    }

    const orders = (ordersRes.data ?? []) as unknown as OrderRef[];
    this.orders.set(orders);
    this.lines.set((linesRes.data ?? []) as LineRef[]);

    const aktif = orders;
    if (aktif.length === 0) {
      this.dailyRows.set([]);
      this.hourlyRows.set([]);
      this.selectedOrderId.set('');
      this.errorMsg.set('');
      return;
    }

    // Default: order aktif terbaru (orders sudah urut created_at desc).
    if (!aktif.some((o) => o.id === this.selectedOrderId())) {
      this.selectedOrderId.set(aktif[0].id);
    }

    // Daily hanya untuk order aktif (membatasi jumlah baris yang ditarik),
    // lalu hourly hanya untuk daily tersebut (pola production-hourly).
    const dailyRes = await supabase
      .from('production_daily')
      .select('id, order_id, line_id, target_per_day, status')
      .in(
        'order_id',
        aktif.map((o) => o.id),
      );
    if (dailyRes.error) {
      this.errorMsg.set('Gagal memuat produksi per jam: ' + dailyRes.error.message);
      return;
    }
    const daily = (dailyRes.data ?? []) as DailyRef[];
    this.dailyRows.set(daily);

    if (daily.length > 0) {
      const hourlyRes = await supabase
        .from('production_hourly')
        .select('daily_id, qty')
        .in(
          'daily_id',
          daily.map((d) => d.id),
        );
      if (hourlyRes.error) {
        this.errorMsg.set('Gagal memuat output per jam: ' + hourlyRes.error.message);
        return;
      }
      this.hourlyRows.set((hourlyRes.data ?? []) as HourlyRef[]);
    } else {
      this.hourlyRows.set([]);
    }
    this.errorMsg.set('');
  }

  onOrderSearch(value: string) {
    this.orderQuery.set(value);
    this.orderOpen.set(true);
  }

  selectOrder(id: string) {
    this.selectedOrderId.set(id);
    const o = this.activeOrders().find((x) => x.id === id);
    this.orderQuery.set(
      o ? `${o.no_order} — ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}`.trim() : '',
    );
    this.orderOpen.set(false);
this.detailView.set(true);
void this.loadStages(id);
}
// --- Progres per departemen -------------------------------------------
// Empat tahap: Cutting (set panel lengkap) -> Produksi (jadi, tutup)
// -> Finishing & QC (lulus) -> Pengiriman (terkirim). Persen dihitung
// terhadap qty_order. Antre = qty tahap sebelumnya - qty tahap ini.
// Status:
//   Selesai     persen >= 100%
//   Belum mulai qty 0 dan tidak ada antrean
//   Macet       ada antrean dan aktivitas terakhir > 3 hari lalu
//               (atau belum pernah jalan padahal antrean sudah ada
//               lebih dari 3 hari sejak order dibuat)
//   Tertinggal  persen tertinggal > 20 poin dari tahap sebelumnya
//   Berjalan    selain itu
async loadStages(orderId: string): Promise<void> {
  const order = this.orders().find((o) => o.id === orderId);
  if (!order) return;
  this.stageLoading.set(true);
  try {
    const [panelRes, cutRes, qcRes, shipRes] = await Promise.all([
      supabase
        .from('stock_movements')
        .select('bagian, qty_masuk, tanggal')
        .eq('order_id', orderId)
        .eq('jenis', 'panel')
        .gt('qty_masuk', 0),
      supabase.from('cutting_batches').select('tanggal').eq('order_id', orderId),
      supabase
        .from('qc_batches')
        .select('tanggal, qty_lulus, qty_repair, qty_reject')
        .eq('order_id', orderId),
      supabase.from('shipments').select('tanggal, qty_kirim').eq('order_id', orderId),
    ]);
    if (panelRes.error || cutRes.error || qcRes.error || shipRes.error) {
      this.errorMsg.set(
        'Gagal memuat progres departemen: ' +
          (panelRes.error?.message ?? cutRes.error?.message ?? qcRes.error?.message ?? shipRes.error?.message),
      );
      return;
    }
    const qtyOrder = Number(order.qty_order) || 0;
    const terakhirDari = (rows: { tanggal: string }[]) =>
      rows.length ? rows.map((r) => r.tanggal).sort().at(-1)! : null;

    // Cutting: set lengkap = qty terkecil antar bagian panel.
    const perBagian = new Map<string, number>();
    for (const m of panelRes.data ?? []) {
      const b = (m.bagian ?? '').trim() || 'Panel Umum';
      perBagian.set(b, (perBagian.get(b) ?? 0) + Number(m.qty_masuk));
    }
    const setPanel = perBagian.size ? Math.min(...perBagian.values()) : 0;
    const bagianTerlemah = [...perBagian.entries()].sort((a, b) => a[1] - b[1])[0];

    const jadi = this.totalJadi(orderId);
    const dailyTutup = this.dailyRows().filter(
      (d) => d.order_id === orderId && d.status === 'tutup',
    );
    // Tanggal daily tidak ikut ditarik di loadData; ambil khusus di sini.
    const dailyRes = await supabase
      .from('production_daily')
      .select('tanggal')
      .eq('order_id', orderId)
      .eq('status', 'tutup');
    const qc = qcRes.data ?? [];
    const lulus = qc.reduce((s, q) => s + Number(q.qty_lulus), 0);
    const repair = qc.reduce((s, q) => s + Number(q.qty_repair), 0);
    const reject = qc.reduce((s, q) => s + Number(q.qty_reject), 0);
    const kirim = (shipRes.data ?? []).reduce((s, x) => s + Number(x.qty_kirim), 0);

    const mentah: { nama: string; qty: number; terakhir: string | null; catatan: string }[] = [
      {
        nama: 'Cutting',
        qty: setPanel,
        terakhir: terakhirDari(cutRes.data ?? []),
        catatan: bagianTerlemah ? `set lengkap, bagian terlemah: ${bagianTerlemah[0]} (${this.formatNum(bagianTerlemah[1])} pcs)` : 'belum ada panel',
      },
      {
        nama: 'Produksi',
        qty: jadi,
        terakhir: terakhirDari(dailyRes.data ?? []),
        catatan: `${dailyTutup.length} hari tutup`,
      },
      {
        nama: 'Finishing & QC',
        qty: lulus,
        terakhir: terakhirDari(qc),
        catatan: `repair ${this.formatNum(repair)} · reject ${this.formatNum(reject)}`,
      },
      {
        nama: 'Pengiriman',
        qty: kirim,
        terakhir: terakhirDari(shipRes.data ?? []),
        catatan: `${(shipRes.data ?? []).length} surat jalan`,
      },
    ];

    const dibuat = (order.created_at ?? '').slice(0, 10);
    const rows: StageRow[] = mentah.map((m, i) => {
      const persen = qtyOrder > 0 ? m.qty / qtyOrder : 0;
      const antre = i === 0 ? Math.max(0, qtyOrder - m.qty) : Math.max(0, mentah[i - 1].qty - m.qty);
      const hariSejak = m.terakhir ? this.daysBetween(m.terakhir, this.todayKey) : null;
      const persenSebelum = i === 0 ? 1 : qtyOrder > 0 ? mentah[i - 1].qty / qtyOrder : 0;
      let status: StageRow['status'];
      if (persen >= 1) status = 'Selesai';
      else if (m.qty === 0 && antre === 0) status = 'Belum mulai';
      else if (
        antre > 0 &&
        ((hariSejak !== null && hariSejak > 3) ||
          (hariSejak === null && this.daysBetween(dibuat, this.todayKey) > 3))
      )
        status = 'Macet';
      else if (persenSebelum - persen > 0.2) status = 'Tertinggal';
      else status = 'Berjalan';
      return { ...m, persen, antre, hariSejak, status };
    });
    this.stageRows.set(rows);
  } finally {
    this.stageLoading.set(false);
  }
}

/** Tahap dengan antrean terbesar yang belum selesai (titik macet). */
bottleneck = computed(() => {
  const rows = this.stageRows().filter((r) => r.status === 'Macet' || r.status === 'Tertinggal');
  if (!rows.length) return null;
  return rows.sort((a, b) => b.antre - a.antre)[0];
});

  exitDetail() {
  this.detailView.set(false);
  this.orderQuery.set('');
}

  closeOrderSoon() {
    // Tutup setelah klik opsi sempat jalan (blur terjadi sebelum click).
    setTimeout(() => this.orderOpen.set(false), 150);
  }


  /** Preset periode export: 'bulan-ini' atau 'bulan-lalu'. */
  presetPeriode(jenis: 'bulan-ini' | 'bulan-lalu'): void {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + (jenis === 'bulan-lalu' ? -1 : 0);
    const awal = new Date(y, m, 1);
    const akhir = jenis === 'bulan-lalu' ? new Date(y, m + 1, 0) : now;
    this.expDari.set(awal.toLocaleDateString('en-CA'));
    this.expSampai.set(akhir.toLocaleDateString('en-CA'));
  }

  // --- Export Excel satu order (semua departemen) ------------------------
// Sheet: Ringkasan Departemen, Produksi Harian, Cutting, QC, Pengiriman.
async exportOrder(): Promise<void> {
  const s = this.selectedSummary();
  if (!s || this.exporting()) return;
  const order = s.order;
  this.exporting.set(true);
  this.errorMsg.set('');
  try {
    if (this.stageRows().length === 0) await this.loadStages(order.id);
    const [dailyRes, cutRes, qcRes, shipRes] = await Promise.all([
      supabase
        .from('production_daily')
        .select('id, tanggal, warna, mp, jam_kerja, target_per_day, smv_snapshot, status, lines(nama, urutan)')
        .eq('order_id', order.id)
        .order('tanggal'),
      supabase
        .from('cutting_batches')
        .select('tanggal, qty_bahan_terpakai, qty_hasil, warna, materials(kode, nama, satuan)')
        .eq('order_id', order.id)
        .order('tanggal'),
      supabase
        .from('qc_batches')
        .select('tanggal, qty_lulus, qty_repair, qty_reject, warna, alasan_reject')
        .eq('order_id', order.id)
        .order('tanggal'),
      supabase
        .from('shipments')
        .select('tanggal, qty_kirim, warna, tujuan, ref_dokumen')
        .eq('order_id', order.id)
        .order('tanggal'),
    ]);
    const err = dailyRes.error ?? cutRes.error ?? qcRes.error ?? shipRes.error;
    if (err) throw new Error(err.message);
    const daily = (dailyRes.data ?? []) as unknown as {
      id: string; tanggal: string; warna: string | null; mp: number; jam_kerja: number;
      target_per_day: number | null; smv_snapshot: number | null; status: string;
      lines: { nama: string; urutan: number } | null;
    }[];
    const hourlyRes = daily.length
      ? await supabase.from('production_hourly').select('daily_id, qty').in('daily_id', daily.map((d) => d.id))
      : { data: [] as HourlyRef[], error: null };
    if (hourlyRes.error) throw new Error(hourlyRes.error.message);
    const aktualByDaily = new Map<string, number>();
    for (const h of (hourlyRes.data ?? []) as HourlyRef[]) {
      aktualByDaily.set(h.daily_id, (aktualByDaily.get(h.daily_id) ?? 0) + Number(h.qty));
    }

    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'zeerp';
    const garis = { style: 'thin' as const, color: { argb: 'FFB6C2D2' } };
    const border = { top: garis, left: garis, bottom: garis, right: garis };
    const judul = `LAPORAN ORDER ${order.no_order} \u2014 ${order.styles?.kode ?? '-'} ${order.styles?.nama ?? ''}`.trim();

    const buatSheet = (
      nama: string,
      header: string[],
      rows: (string | number)[][],
      cols: number[],
      totalCols: number[] = [],
      persenCols: number[] = [],
    ) => {
      const ws = wb.addWorksheet(nama);
      ws.columns = cols.map((width) => ({ width }));
      ws.mergeCells(1, 1, 1, header.length);
      const cJudul = ws.getCell(1, 1);
      cJudul.value = judul;
      cJudul.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F2A52' } };
      ws.getRow(1).height = 22;
      ws.mergeCells(2, 1, 2, header.length);
      const cSub = ws.getCell(2, 1);
      cSub.value =
        `Buyer: ${order.buyers?.nama ?? '-'} \u00b7 Qty order: ${this.formatNum(s.qty)} pcs \u00b7 ` +
        `Deadline: ${this.formatDate(s.deadline)} (${s.sisaHariLabel}) \u00b7 Dicetak ${this.formatDate(this.todayKey)} dari zeerp`;
      cSub.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
      const headerRow = ws.getRow(3);
      header.forEach((h, i) => {
        const cell = headerRow.getCell(i + 1);
        cell.value = h;
        cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = border;
      });
      headerRow.height = 30;
      rows.forEach((r, ri) => {
        const row = ws.getRow(4 + ri);
        r.forEach((v, ci) => {
          const cell = row.getCell(ci + 1);
          cell.value = v;
          cell.font = { name: 'Calibri', size: 11 };
          cell.border = border;
          cell.alignment = { vertical: 'middle', horizontal: typeof v === 'number' ? 'right' : 'left' };
          if (typeof v === 'number') cell.numFmt = persenCols.includes(ci) ? '0.0"%"' : '#,##0';
          if (ri % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
        });
      });
      if (totalCols.length) {
        const totalRow = ws.getRow(4 + rows.length);
        totalRow.getCell(1).value = 'TOTAL';
        for (const c of totalCols) {
          const col = String.fromCharCode(65 + c);
          const cell = totalRow.getCell(c + 1);
          cell.value = { formula: `SUM(${col}4:${col}${3 + rows.length})` };
          cell.numFmt = '#,##0';
        }
        totalRow.eachCell({ includeEmpty: true }, (cell) => {
          cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F2A52' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
          cell.border = { ...border, top: { style: 'medium' as const, color: { argb: 'FF2563EB' } } };
          cell.alignment = { vertical: 'middle', horizontal: cell.col === 'A' ? 'left' : 'right' };
        });
      }
      ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: header.length } };
      ws.views = [{ state: 'frozen', ySplit: 3 }];
      ws.pageSetup = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
    };

    buatSheet(
      'Ringkasan Departemen',
      ['Departemen', 'Qty', 'Qty Order', 'Progres %', 'Antre', 'Status', 'Aktivitas Terakhir', 'Catatan'],
      this.stageRows().map((r) => [
        r.nama, r.qty, s.qty, Math.round(r.persen * 1000) / 10, r.antre, r.status,
        r.terakhir ? this.formatDate(r.terakhir) : '-', r.catatan,
      ]),
      [20, 11, 11, 11, 11, 13, 18, 46], [], [3],
    );
    buatSheet(
      'Per Line',
      ['Line', 'Hari Produksi', 'Target', 'Aktual', 'Selisih', 'Pencapaian %', 'Status'],
      this.lineRows(order.id).map((r) => {
        const hari = new Set(
          daily.filter((d) => d.status === 'tutup' && (d.lines?.nama ?? '') === r.lineNama).map((d) => d.tanggal),
        ).size;
        return [
          `Line ${r.lineNama}`, hari, r.target, r.aktual, r.selisih,
          r.target > 0 ? Math.round((r.aktual / r.target) * 1000) / 10 : '-', r.status,
        ] as (string | number)[];
      }),
      [12, 13, 11, 11, 10, 13, 13], [2, 3, 4], [5],
    );
    buatSheet(
      'Produksi Harian',
      ['Tanggal', 'Line', 'Warna', 'MP', 'Jam Kerja', 'SMV', 'Target', 'Aktual', 'Selisih', 'EFF %', 'Status'],
      daily.map((d) => {
        const aktual = aktualByDaily.get(d.id) ?? 0;
        const target = Number(d.target_per_day ?? 0);
        const smv = d.smv_snapshot === null ? null : Number(d.smv_snapshot);
        const eff = smv !== null && d.mp > 0 && d.jam_kerja > 0
          ? Math.round(((smv * aktual) / (d.mp * d.jam_kerja * 60)) * 1000) / 10 : '-';
        return [
          this.formatDate(d.tanggal), `Line ${d.lines?.nama ?? '-'}`, d.warna ?? '-',
          d.mp, d.jam_kerja, smv ?? '-', target, aktual, aktual - target, eff, d.status,
        ] as (string | number)[];
      }),
      [14, 10, 12, 8, 10, 9, 10, 10, 10, 9, 10], [6, 7, 8], [9],
    );
    buatSheet(
      'Cutting',
      ['Tanggal', 'Bahan', 'Qty Bahan Terpakai', 'Satuan', 'Qty Hasil Panel', 'Warna'],
      ((cutRes.data ?? []) as unknown as {
        tanggal: string; qty_bahan_terpakai: number; qty_hasil: number; warna: string | null;
        materials: { kode: string; nama: string; satuan: string } | null;
      }[]).map((c) => [
        this.formatDate(c.tanggal),
        `${c.materials?.kode ?? '-'} ${c.materials?.nama ?? ''}`.trim(),
        Number(c.qty_bahan_terpakai), c.materials?.satuan ?? '-', c.qty_hasil, c.warna ?? '-',
      ]),
      [14, 30, 18, 10, 16, 12], [4],
    );
    buatSheet(
      'QC',
      ['Tanggal', 'Warna', 'Qty Lulus', 'Qty Repair', 'Qty Reject', 'Alasan Reject'],
      ((qcRes.data ?? []) as unknown as {
        tanggal: string; qty_lulus: number; qty_repair: number; qty_reject: number;
        warna: string | null; alasan_reject: string | null;
      }[]).map((q) => [
        this.formatDate(q.tanggal), q.warna ?? '-', q.qty_lulus, q.qty_repair, q.qty_reject,
        q.alasan_reject ?? '-',
      ]),
      [14, 12, 11, 11, 11, 30], [2, 3, 4],
    );
    buatSheet(
      'Pengiriman',
      ['Tanggal', 'Warna', 'Qty Kirim', 'Tujuan', 'Ref Dokumen'],
      ((shipRes.data ?? []) as unknown as {
        tanggal: string; qty_kirim: number; warna: string | null;
        tujuan: string | null; ref_dokumen: string | null;
      }[]).map((x) => [
        this.formatDate(x.tanggal), x.warna ?? '-', x.qty_kirim, x.tujuan ?? '-', x.ref_dokumen ?? '-',
      ]),
      [14, 12, 11, 26, 18], [2],
    );

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-order-${order.no_order}-${this.todayKey}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  } catch (e) {
    this.errorMsg.set('Gagal export order: ' + (e instanceof Error ? e.message : String(e)));
  } finally {
    this.exporting.set(false);
  }
}

  // --- Export Excel per periode -----------------------------------------
  // Menarik production_daily status 'tutup' dengan tanggal di antara
  // expDari..expSampai (inklusif), SEMUA order (termasuk yang sudah
  // Selesai, supaya laporan bulan lalu utuh). Aktual = sum
  // production_hourly.qty per baris harian — sumber sama dengan
  // Total Jadi di kartu order.
  // 3 sheet: Ringkasan per Order, Ringkasan per Line, Detail Harian.
  async exportPeriode(): Promise<void> {
    const dari = this.expDari();
    const sampai = this.expSampai();
    if (!dari || !sampai || dari > sampai) {
      this.errorMsg.set('Periode export tidak valid: tanggal "dari" harus sebelum/sama dengan "sampai".');
      return;
    }
    this.exporting.set(true);
    this.errorMsg.set('');
    try {
      const dailyRes = await supabase
        .from('production_daily')
        .select(
          'id, tanggal, line_id, order_id, warna, mp, jam_kerja, target_per_day, smv_snapshot, ' +
            'orders(no_order, qty_order, status, styles(kode, nama), buyers(nama)), lines(nama, urutan)',
        )
        .eq('status', 'tutup')
        .gte('tanggal', dari)
        .lte('tanggal', sampai)
        .order('tanggal')
        .order('created_at');
      if (dailyRes.error) throw new Error(dailyRes.error.message);
      const daily = (dailyRes.data ?? []) as unknown as ExportDailyRef[];
      if (daily.length === 0) {
        this.errorMsg.set(`Tidak ada data produksi (status tutup) pada periode ${this.formatDate(dari)} s.d. ${this.formatDate(sampai)}.`);
        return;
      }

      const hourlyRes = await supabase
        .from('production_hourly')
        .select('daily_id, qty')
        .in('daily_id', daily.map((d) => d.id));
      if (hourlyRes.error) throw new Error(hourlyRes.error.message);
      const aktualByDaily = new Map<string, number>();
      for (const h of (hourlyRes.data ?? []) as HourlyRef[]) {
        aktualByDaily.set(h.daily_id, (aktualByDaily.get(h.daily_id) ?? 0) + Number(h.qty));
      }

      interface Agg { target: number; aktual: number; hari: Set<string> }
      const perOrder = new Map<string, Agg & { ref: ExportDailyRef }>();
      const perLine = new Map<string, Agg & { nama: string; urutan: number }>();
      const detail: (string | number)[][] = [];
      for (const d of daily) {
        const target = Number(d.target_per_day ?? 0);
        const aktual = aktualByDaily.get(d.id) ?? 0;
        const oKey = d.order_id ?? '(tanpa order)';
        if (!perOrder.has(oKey)) perOrder.set(oKey, { target: 0, aktual: 0, hari: new Set(), ref: d });
        const po = perOrder.get(oKey)!;
        po.target += target; po.aktual += aktual; po.hari.add(d.tanggal);
        const lKey = d.line_id;
        if (!perLine.has(lKey)) perLine.set(lKey, { target: 0, aktual: 0, hari: new Set(), nama: d.lines?.nama ?? '-', urutan: d.lines?.urutan ?? 99 });
        const pl = perLine.get(lKey)!;
        pl.target += target; pl.aktual += aktual; pl.hari.add(d.tanggal);

        const mp = Number(d.mp ?? 0);
        const jam = Number(d.jam_kerja ?? 0);
        const smv = d.smv_snapshot === null ? null : Number(d.smv_snapshot);
        const eff = smv !== null && mp > 0 && jam > 0 ? Math.round(((smv * aktual) / (mp * jam * 60)) * 1000) / 10 : '-';
        detail.push([
          this.formatDate(d.tanggal),
          d.orders?.no_order ?? '-',
          `${d.orders?.styles?.kode ?? '-'} ${d.orders?.styles?.nama ?? ''}`.trim(),
          d.warna ?? '-',
          `Line ${d.lines?.nama ?? '-'}`,
          mp, jam, smv ?? '-', target, aktual, aktual - target, eff,
        ]);
      }

      const orderRows = [...perOrder.values()]
        .sort((a, b) => (a.ref.orders?.no_order ?? '').localeCompare(b.ref.orders?.no_order ?? ''))
        .map((po) => {
          const o = po.ref.orders;
          return [
            o?.no_order ?? '-',
            `${o?.styles?.kode ?? '-'} ${o?.styles?.nama ?? ''}`.trim(),
            o?.buyers?.nama ?? '-',
            o?.qty_order ?? '-',
            o?.status ?? '-',
            po.hari.size, po.target, po.aktual, po.aktual - po.target,
            po.target > 0 ? Math.round((po.aktual / po.target) * 1000) / 10 : '-',
          ] as (string | number)[];
        });
      const lineRowsX = [...perLine.values()]
        .sort((a, b) => a.urutan - b.urutan)
        .map((pl) => [
          `Line ${pl.nama}`, pl.hari.size, pl.target, pl.aktual, pl.aktual - pl.target,
          pl.target > 0 ? Math.round((pl.aktual / pl.target) * 1000) / 10 : '-',
        ] as (string | number)[]);

      // --- Tulis Excel rapi pakai ExcelJS (lazy-load supaya bundle awal
      // tidak membengkak; SheetJS gratis tidak bisa styling/garis tabel).
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = 'zeerp';
      const judul = `LAPORAN PRODUKSI ${this.formatDate(dari).toUpperCase()} \u2014 ${this.formatDate(sampai).toUpperCase()}`;
      const garis = { style: 'thin' as const, color: { argb: 'FFB6C2D2' } };
      const border = { top: garis, left: garis, bottom: garis, right: garis };

      const buatSheet = (
        nama: string,
        header: string[],
        rows: (string | number)[][],
        cols: number[],
        totalCols: number[],
        persenCols: number[] = [],
      ) => {
        const ws = wb.addWorksheet(nama);
        ws.columns = cols.map((width) => ({ width }));
        ws.mergeCells(1, 1, 1, header.length);
        const cJudul = ws.getCell(1, 1);
        cJudul.value = judul;
        cJudul.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF0F2A52' } };
        ws.getRow(1).height = 22;
        ws.mergeCells(2, 1, 2, header.length);
        const cSub = ws.getCell(2, 1);
        cSub.value = `PT Jumpwin Sports Indonesia \u00b7 Dicetak ${this.formatDate(this.todayKey)} dari zeerp \u00b7 Hanya data yang sudah Tutup Hari`;
        cSub.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };

        const headerRow = ws.getRow(3);
        header.forEach((h, i) => {
          const cell = headerRow.getCell(i + 1);
          cell.value = h;
          cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
          cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
          cell.border = border;
        });
        headerRow.height = 30;

        rows.forEach((r, ri) => {
          const row = ws.getRow(4 + ri);
          r.forEach((v, ci) => {
            const cell = row.getCell(ci + 1);
            cell.value = v;
            cell.font = { name: 'Calibri', size: 11 };
            cell.border = border;
            cell.alignment = { vertical: 'middle', horizontal: typeof v === 'number' ? 'right' : 'left' };
            if (typeof v === 'number') cell.numFmt = persenCols.includes(ci) ? '0.0"%"' : '#,##0';
            if (ri % 2 === 1) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
            }
          });
        });

        const totalRow = ws.getRow(4 + rows.length);
        totalRow.getCell(1).value = 'TOTAL';
        for (const c of totalCols) {
          const col = String.fromCharCode(65 + c);
          const cell = totalRow.getCell(c + 1);
          cell.value = { formula: `SUM(${col}4:${col}${3 + rows.length})` };
          cell.numFmt = '#,##0';
        }
        totalRow.eachCell({ includeEmpty: true }, (cell) => {
          cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0F2A52' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
          cell.border = { ...border, top: { style: 'medium' as const, color: { argb: 'FF2563EB' } } };
          cell.alignment = { vertical: 'middle', horizontal: cell.col === 'A' ? 'left' : 'right' };
        });
        ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3 + rows.length, column: header.length } };
        ws.views = [{ state: 'frozen', ySplit: 3 }];
        ws.pageSetup = { orientation: 'landscape', fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
      };

      buatSheet(
        'Ringkasan per Order',
        ['No Order', 'Style', 'Buyer', 'Qty Order', 'Status Order', 'Hari Produksi', 'Target Periode', 'Aktual Periode', 'Selisih', 'Pencapaian %'],
        orderRows, [14, 30, 22, 11, 13, 13, 14, 14, 10, 13], [6, 7, 8], [9],
      );
      buatSheet(
        'Ringkasan per Line',
        ['Line', 'Hari Produksi', 'Target Periode', 'Aktual Periode', 'Selisih', 'Pencapaian %'],
        lineRowsX, [12, 13, 14, 14, 10, 13], [2, 3, 4], [5],
      );
      buatSheet(
        'Detail Harian',
        ['Tanggal', 'No Order', 'Style', 'Warna', 'Line', 'MP', 'Jam Kerja', 'SMV', 'Target', 'Aktual', 'Selisih', 'EFF %'],
        detail, [14, 14, 30, 12, 10, 8, 10, 9, 10, 10, 10, 9], [8, 9, 10], [11],
      );

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `laporan-produksi-${dari}_sd_${sampai}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      this.errorMsg.set('Gagal export periode: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      this.exporting.set(false);
    }
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 4 });
  }

  formatPersen(n: number): string {
    return (n * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%';
  }

  formatDate(d: string | null): string {
    if (!d) return '-';
    return new Date(d + 'T00:00:00').toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }
}