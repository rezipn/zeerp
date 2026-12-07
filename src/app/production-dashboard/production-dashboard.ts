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
import * as XLSX from 'xlsx';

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

  /** Order aktif = status bukan 'Selesai', sudah urut created_at desc. */
  activeOrders = computed(() => this.orders().filter((o) => o.status !== 'Selesai'));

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

    const aktif = orders.filter((o) => o.status !== 'Selesai');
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
    const sel = aktif.find((o) => o.id === this.selectedOrderId()) ?? aktif[0];
    this.orderQuery.set(
      `${sel.no_order} — ${sel.styles?.kode ?? ''} ${sel.styles?.nama ?? ''}`.trim(),
    );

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
  }

  closeOrderSoon() {
    // Tutup setelah klik opsi sempat jalan (blur terjadi sebelum click).
    setTimeout(() => this.orderOpen.set(false), 150);
  }

  // --- Export XLSX (SheetJS) --------------------------------------------
  // 2 sheet: "Ringkasan Order" (satu baris per order aktif) dan
  // "Detail per Line" (satu baris per order aktif per line).
  // Nama file: dashboard-produksi-YYYY-MM-DD.xlsx (tanggal hari ini).
  exportXlsx(): void {
    if (this.loading() || this.activeOrders().length === 0) return;

    const ringkasan: (string | number)[][] = [
      [
        'No Order',
        'Style',
        'Buyer',
        'Qty Order',
        'Deadline',
        'Sisa Hari',
        'Total Jadi',
        'Progres %',
        'Harapan Hari Ini',
        'Selisih Pace',
        'Status Pace',
      ],
    ];
    for (const o of this.activeOrders()) {
      const s = this.summaryOf(o);
      ringkasan.push([
        o.no_order,
        `${o.styles?.kode ?? '-'} ${o.styles?.nama ?? ''}`.trim(),
        o.buyers?.nama ?? '-',
        s.qty,
        s.deadline ? this.formatDate(s.deadline) : '-',
        s.sisaHari ?? '-',
        s.jadi,
        Math.round(s.progres * 1000) / 10,
        s.harapan ?? '-',
        s.selisihPace ?? '-',
        s.statusPace,
      ]);
    }

    const detail: (string | number)[][] = [
      ['No Order', 'Line', 'Target', 'Aktual', 'Selisih', 'Status'],
    ];
    for (const o of this.activeOrders()) {
      for (const r of this.lineRows(o.id)) {
        detail.push([o.no_order, `Line ${r.lineNama}`, r.target, r.aktual, r.selisih, r.status]);
      }
    }

    const wb = XLSX.utils.book_new();
    const wsRingkasan = XLSX.utils.aoa_to_sheet(ringkasan);
    const wsDetail = XLSX.utils.aoa_to_sheet(detail);
    wsRingkasan['!cols'] = [
      { wch: 14 }, { wch: 28 }, { wch: 18 }, { wch: 11 }, { wch: 13 },
      { wch: 10 }, { wch: 11 }, { wch: 10 }, { wch: 16 }, { wch: 12 }, { wch: 13 },
    ];
    wsDetail['!cols'] = [
      { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 13 },
    ];
    XLSX.utils.book_append_sheet(wb, wsRingkasan, 'Ringkasan Order');
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Detail per Line');
    XLSX.writeFile(wb, `dashboard-produksi-${this.todayKey}.xlsx`);
  }

  // --- Format (pola dashboard.ts / production-hourly.ts) -----------------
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