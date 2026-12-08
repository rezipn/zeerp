import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';
import { animate } from 'animejs';

interface LineRef {
  id: string;
  nama: string;
  urutan: number;
  aktif: boolean;
}

interface StyleRef {
  id: string;
  kode: string;
  nama: string;
}

interface OrderRef {
  id: string;
  no_order: string;
  style_id: string;
  status: string;
  styles: { kode: string; nama: string } | null;
}

interface DailyRow {
  id: string;
  tanggal: string;
  line_id: string;
  style_id: string;
  order_id: string | null;
  mp: number;
  jam_kerja: number;
  eff_target: number;
  target_per_day: number | null;
  smv_snapshot: number | null;
  remarks: string | null;
  warna: string | null;
  status: string;
  production_batch_id: string | null;
  lines: { nama: string } | null;
  styles: { kode: string; nama: string } | null;
  orders: { no_order: string } | null;
}

interface HourlyRow {
  daily_id: string;
  jam_ke: number;
  qty: number;
}

interface BomRef {
  id: string;
  style_id: string;
  material_id: string;
  kebutuhan_per_pcs: number | null;
  materials: { kode: string; nama: string; jenis: string | null; satuan: string };
}

interface MovementSum {
  material_id: string | null;
  order_id: string | null;
  bagian: string | null;
  warna: string | null;
  qty_masuk: number;
  qty_keluar: number;
  ref_id: string | null;
}

interface SmvOp {
  style_id: string;
  waktu_dasar_menit: number;
  allowance_persen: number;
}

@Component({
  imports: [Loader],
  selector: 'app-production-hourly',
  styleUrl: './production-hourly.scss',
  templateUrl: './production-hourly.html',
})
export class ProductionHourly implements OnInit {
  profile = inject(ProfileService);

  lines = signal<LineRef[]>([]);
  styles = signal<StyleRef[]>([]);
  orders = signal<OrderRef[]>([]);
  dailyRows = signal<DailyRow[]>([]);
  hourlyRows = signal<HourlyRow[]>([]);
  smvOps = signal<SmvOp[]>([]);
  bomItems = signal<BomRef[]>([]);
  panelMovements = signal<MovementSum[]>([]);
  bahanMovements = signal<MovementSum[]>([]);
  wipMovements = signal<MovementSum[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter baris hari ini (tanggal sudah dipilih lewat date picker di atas)
q = signal('');
fLineFilter = signal('');
fStatusFilter = signal('');

filteredDailyRows = computed(() => {
  const k = this.q().trim().toLowerCase();
  const l = this.fLineFilter();
  const st = this.fStatusFilter();
  return this.dailyRows().filter((r) => {
    if (l && r.line_id !== l) return false;
    if (st && r.status !== st) return false;
    if (!k) return true;
    const teks =
      `${r.lines?.nama ?? ''} ${r.styles?.kode ?? ''} ${r.styles?.nama ?? ''} ${r.orders?.no_order ?? ''} ${r.warna ?? ''} ${r.remarks ?? ''}`.toLowerCase();
    return teks.includes(k);
  });
});

resetFilter() {
  this.q.set('');
  this.fLineFilter.set('');
  this.fStatusFilter.set('');
}

  saving = signal(false);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));

  // Form baris baru
  showForm = signal(false);
  nLineId = signal('');
  nStyleId = signal('');
  nOrderId = signal('');
  nMp = signal('');
  nJamKerja = signal('8');
  nEffTarget = signal('80');
  nTargetPerDay = signal('');
  nSmv = signal('');
  nWarna = signal('');
  orderWarnaList = signal<string[]>([]);

  rowToClose = signal<DailyRow | null>(null);
  rowToReopen = signal<DailyRow | null>(null);
  rowToDelete = signal<DailyRow | null>(null);
  busy = signal(false);

  canWrite = computed(() => ['admin', 'produksi'].includes(this.profile.role() ?? ''));
  isAdmin = computed(() => this.profile.role() === 'admin');

  ordersOfStyle = computed(() =>
    this.orders().filter((o) => o.style_id === this.nStyleId()),
  );

  smvOfStyle(styleId: string): number {
    return this.smvOps()
      .filter((o) => o.style_id === styleId)
      .reduce(
        (sum, o) => sum + Number(o.waktu_dasar_menit) * (1 + Number(o.allowance_persen) / 100),
        0,
      );
  }

  // Target per hari dari rumus: MP x jam kerja x 60 x eff% / SMV
  // SMV diinput manual (keputusan IE 2026-12-04); Master SMV hanya untuk isian awal.
  autoTarget = computed(() => {
    const smv = this.parseNum(this.nSmv()) ?? this.smvOfStyle(this.nStyleId());
    const mp = this.parseNum(this.nMp()) ?? 0;
    const jam = this.parseNum(this.nJamKerja()) ?? 0;
    const eff = this.parseNum(this.nEffTarget()) ?? 0;
    if (!smv || !mp || !jam || !eff) return null;
    return Math.round((mp * jam * 60 * (eff / 100)) / smv);
  });

  hourlyOf(dailyId: string): number[] {
    const arr = new Array(12).fill(0);
    for (const h of this.hourlyRows()) {
      if (h.daily_id === dailyId && h.jam_ke >= 1 && h.jam_ke <= 12) {
        arr[h.jam_ke - 1] = Number(h.qty);
      }
    }
    return arr;
  }

  totalOf(row: DailyRow): number {
    return this.hourlyOf(row.id).reduce((s, q) => s + q, 0);
  }

  targetOf(row: DailyRow): number {
    if (row.target_per_day !== null && Number(row.target_per_day) > 0) {
      return Number(row.target_per_day);
    }
    const smv = Number(row.smv_snapshot ?? 0);
    if (!smv || !Number(row.mp) || !Number(row.jam_kerja)) return 0;
    return Math.round(
      (Number(row.mp) * Number(row.jam_kerja) * 60 * (Number(row.eff_target) / 100)) / smv,
    );
  }

  // Minutes (target) = SMV x Target per Day — sama seperti kolom MINUTES di Excel
  minutesOf(row: DailyRow): number {
    return Number(row.smv_snapshot ?? 0) * this.targetOf(row);
  }

  targetPerJam(row: DailyRow): number {
    const jam = Number(row.jam_kerja);
    return jam ? this.targetOf(row) / jam : 0;
  }
  // Menit yang dihasilkan = total output per jam x SMV (kolom TOTAL menit di Excel)
producedMinutesOf(row: DailyRow): number {
  return Number(row.smv_snapshot ?? 0) * this.totalOf(row);
}
  // Eff Target (kolom EFF di TARGET Excel) = Minutes / (MP x jam kerja x 60) — selalu rumus
effTargetOf(row: DailyRow): number {
  const denom = Number(row.mp) * Number(row.jam_kerja) * 60;
  return denom ? this.minutesOf(row) / denom : 0;
}

  effOf(row: DailyRow): number {
    const denom = Number(row.mp) * Number(row.jam_kerja) * 60;
    if (!denom || !row.smv_snapshot) return 0;
    return (Number(row.smv_snapshot) * this.totalOf(row)) / denom;
  }

  grandTotal = computed(() => this.filteredDailyRows().reduce((s, r) => s + this.totalOf(r), 0));
  grandBalance = computed(() =>
    this.filteredDailyRows().reduce((s, r) => s + (this.totalOf(r) - this.targetOf(r)), 0),
  );
  grandEff = computed(() => {
    let num = 0;
    let den = 0;
    for (const r of this.filteredDailyRows()) {
      num += Number(r.smv_snapshot ?? 0) * this.totalOf(r);
      den += Number(r.mp) * Number(r.jam_kerja) * 60;
    }
    return den ? num / den : 0;
  });

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [linesRes, stylesRes, ordersRes, dailyRes, smvRes, bomRes, panelRes, bahanRes, wipRes] =
      await Promise.all([
        supabase.from('lines').select('*').eq('aktif', true).order('urutan'),
        supabase.from('styles').select('id, kode, nama').eq('aktif', true).order('kode'),
        supabase
          .from('orders')
          .select('id, no_order, style_id, status, styles(kode, nama)')
          .order('created_at', { ascending: false }),
        supabase
          .from('production_daily')
          .select('*, lines(nama), styles(kode, nama), orders(no_order)')
          .eq('tanggal', this.fTanggal()),
        supabase.from('smv_operations').select('style_id, waktu_dasar_menit, allowance_persen'),
        supabase.from('bom_items').select('*, materials(kode, nama, jenis, satuan)'),
        supabase
          .from('stock_movements')
          .select('material_id, order_id, bagian, warna, qty_masuk, qty_keluar, ref_id')
          .eq('jenis', 'panel'),
        supabase
          .from('stock_movements')
          .select('material_id, order_id, qty_masuk, qty_keluar, ref_id')
          .eq('jenis', 'bahan'),
        supabase
          .from('stock_movements')
          .select('material_id, order_id, warna, qty_masuk, qty_keluar, ref_id')
          .eq('jenis', 'wip'),
      ]);

    const firstError =
      linesRes.error ??
      stylesRes.error ??
      ordersRes.error ??
      dailyRes.error ??
      bomRes.error ??
      panelRes.error ??
      bahanRes.error ??
      wipRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }

    this.lines.set((linesRes.data ?? []) as LineRef[]);
    this.styles.set((stylesRes.data ?? []) as StyleRef[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    const daily = ((dailyRes.data ?? []) as DailyRow[]).sort((a, b) =>
      (a.lines?.nama ?? '').localeCompare(b.lines?.nama ?? '', undefined, { numeric: true }),
    );
    this.dailyRows.set(daily);
    // smv_operations hanya terbaca admin/produksi (RLS) — peran lain memakai smv_snapshot
    this.smvOps.set((smvRes.data ?? []) as SmvOp[]);
    this.bomItems.set((bomRes.data ?? []) as BomRef[]);
    this.panelMovements.set((panelRes.data ?? []) as MovementSum[]);
    this.bahanMovements.set(
      (bahanRes.data ?? []).map((m) => ({ ...m, bagian: null })) as MovementSum[],
    );
    this.wipMovements.set(
      (wipRes.data ?? []).map((m) => ({ ...m, bagian: null })) as MovementSum[],
    );

    if (daily.length > 0) {
      const { data, error } = await supabase
        .from('production_hourly')
        .select('daily_id, jam_ke, qty')
        .in(
          'daily_id',
          daily.map((d) => d.id),
        );
      if (error) {
        this.errorMsg.set('Gagal memuat output per jam: ' + error.message);
        return;
      }
      this.hourlyRows.set((data ?? []) as HourlyRow[]);
    } else {
      this.hourlyRows.set([]);
    }
    this.errorMsg.set('');
  }

  async onDateChange(value: string) {
    this.fTanggal.set(value);
    this.loading.set(true);
    await this.loadData();
    this.loading.set(false);
  }

  toggleForm() {
    const open = !this.showForm();
    this.showForm.set(open);
    if (open) requestAnimationFrame(() => this.animateFormIn());
  }

  onStyleChange(styleId: string) {
    this.nStyleId.set(styleId);
    const first = this.orders().find((o) => o.style_id === styleId);
    void this.onOrderChange(first?.id ?? '');
    const masterSmv = this.smvOfStyle(styleId);
    this.nSmv.set(masterSmv ? this.formatNum(masterSmv) : '');
    const auto = this.autoTarget();
    if (auto !== null) this.nTargetPerDay.set(this.formatNum(auto));
  }

  refreshAutoTarget() {
    const auto = this.autoTarget();
    if (auto !== null) this.nTargetPerDay.set(this.formatNum(auto));
  }

  async onOrderChange(orderId: string) {
    this.nOrderId.set(orderId);
    if (!orderId) {
      this.orderWarnaList.set([]);
      return;
    }
    const { data } = await supabase
      .from('order_warna')
      .select('warna')
      .eq('order_id', orderId)
      .order('warna');
    this.orderWarnaList.set((data ?? []).map((r: { warna: string }) => r.warna));
  }

  async addRow() {
    const mp = Math.round(this.parseNum(this.nMp()) ?? 0);
    const jam = this.parseNum(this.nJamKerja()) ?? 0;
    const eff = this.parseNum(this.nEffTarget()) ?? 80;
    const target = this.parseNum(this.nTargetPerDay());
    if (!this.nLineId() || !this.nStyleId() || !mp || !jam) return;

    this.saving.set(true);
    const { error } = await supabase.from('production_daily').insert({
      tanggal: this.fTanggal(),
      line_id: this.nLineId(),
      style_id: this.nStyleId(),
      order_id: this.nOrderId() || null,
      mp,
      jam_kerja: jam,
      eff_target: eff,
      target_per_day: target,
      smv_snapshot: this.parseNum(this.nSmv()) ?? (this.smvOfStyle(this.nStyleId()) || null),
      warna: this.nWarna().trim() || null,
      status: 'draft',
    });
    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menambah baris: ' + error.message);
      return;
    }
    this.nMp.set('');
    this.nTargetPerDay.set('');
    this.nWarna.set('');
    await this.loadData();
  }

  async saveHourly(row: DailyRow, jamKe: number, value: string) {
    if (row.status !== 'draft' || !this.canWrite()) return;
    const qty = this.parseNum(value) ?? 0;
    const { error } = await supabase
      .from('production_hourly')
      .upsert(
        { daily_id: row.id, jam_ke: jamKe, qty },
        { onConflict: 'daily_id,jam_ke' },
      );
    if (error) {
      this.errorMsg.set('Gagal menyimpan output jam ke-' + jamKe + ': ' + error.message);
      return;
    }
    this.hourlyRows.update((rows) => {
      const next = rows.filter((r) => !(r.daily_id === row.id && r.jam_ke === jamKe));
      next.push({ daily_id: row.id, jam_ke: jamKe, qty });
      return next;
    });
  }

  async saveDailyField(row: DailyRow, field: string, value: string) {
    if (row.status !== 'draft' || !this.canWrite()) return;
    const payload: Record<string, unknown> = {};
    if (field === 'remarks') payload['remarks'] = value.trim() || null;
    else if (field === 'order_id') payload['order_id'] = value || null;
    else if (field === 'warna') payload['warna'] = value.trim() || null;
    else payload[field] = this.parseNum(value);
    const { error } = await supabase.from('production_daily').update(payload).eq('id', row.id);
    if (error) {
      this.errorMsg.set('Gagal menyimpan perubahan: ' + error.message);
      return;
    }
    await this.loadData();
  }

  // --- Stok untuk posting Tutup Hari (pola sama dengan menu Produksi) ---

  panelByPart = computed(() => {
    const map = new Map<string, Map<string, number>>();
    for (const m of this.panelMovements()) {
      if (!m.order_id) continue;
      const part = m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum';
      let parts = map.get(m.order_id);
      if (!parts) {
        parts = new Map<string, number>();
        map.set(m.order_id, parts);
      }
      parts.set(part, (parts.get(part) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  partsOf(orderId: string): { bagian: string; qty: number }[] {
    const parts = this.panelByPart().get(orderId);
    if (!parts) return [];
    return [...parts.entries()]
      .map(([bagian, qty]) => ({ bagian, qty }))
      .sort((a, b) => a.bagian.localeCompare(b.bagian));
  }

  // Stok panel per warna: kunci (order, warna). Warna kosong = pool lama (null).
  panelByPartWarna = computed(() => {
    const map = new Map<string, Map<string, number>>();
    for (const m of this.panelMovements()) {
      if (!m.order_id) continue;
      const part = m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum';
      const key = `${m.order_id}|${m.warna ?? ''}`;
      let parts = map.get(key);
      if (!parts) {
        parts = new Map<string, number>();
        map.set(key, parts);
      }
      parts.set(part, (parts.get(part) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  partsOfWarna(orderId: string, warna: string | null): { bagian: string; qty: number }[] {
    const parts = this.panelByPartWarna().get(`${orderId}|${warna ?? ''}`);
    if (!parts) return [];
    return [...parts.entries()]
      .map(([bagian, qty]) => ({ bagian, qty }))
      .sort((a, b) => a.bagian.localeCompare(b.bagian));
  }

  bahanStockOf(materialId: string): number {
    return this.bahanMovements()
      .filter((m) => m.material_id === materialId)
      .reduce((s, m) => s + Number(m.qty_masuk) - Number(m.qty_keluar), 0);
  }

  wipStockOf(orderId: string, warna: string | null): number {
    return this.wipMovements()
      .filter((m) => m.order_id === orderId && (m.warna ?? '') === (warna ?? ''))
      .reduce((s, m) => s + Number(m.qty_masuk) - Number(m.qty_keluar), 0);
  }

  buildMovements(batchId: string, row: DailyRow, qtyInt: number, warna: string | null): Record<string, unknown>[] {
    const orderId = row.order_id as string;
    const movements: Record<string, unknown>[] = [
      ...this.partsOfWarna(orderId, warna)
        .map((p) => ({ bagian: p.bagian, keluar: Math.min(qtyInt, Math.max(0, p.qty)) }))
        .filter((p) => p.keluar > 0)
        .map((p) => ({
          tanggal: row.tanggal,
          jenis: 'panel',
          material_id: null,
          order_id: orderId,
          gudang_asal: 'Cutting',
          bagian: p.bagian === 'Panel Umum' ? null : p.bagian,
          warna,
          qty_masuk: 0,
          qty_keluar: p.keluar,
          sumber_transaksi: 'produksi',
          ref_id: batchId,
          catatan: `Output per jam Line ${row.lines?.nama ?? '-'}`,
        })),
      {
        tanggal: row.tanggal,
        jenis: 'wip',
        material_id: null,
        order_id: orderId,
        warna,
        gudang_tujuan: 'Produksi',
        qty_masuk: qtyInt,
        qty_keluar: 0,
        sumber_transaksi: 'produksi',
        ref_id: batchId,
        catatan: `Output per jam Line ${row.lines?.nama ?? '-'}`,
      },
    ];

    const accessories = this.bomItems().filter(
      (b) =>
        b.style_id === row.style_id &&
        b.materials.jenis === 'Aksesoris' &&
        b.kebutuhan_per_pcs !== null &&
        Number(b.kebutuhan_per_pcs) > 0,
    );
    for (const acc of accessories) {
      const perlu = Number(acc.kebutuhan_per_pcs) * qtyInt;
      const keluar = Math.min(perlu, Math.max(0, this.bahanStockOf(acc.material_id)));
      if (keluar <= 0) continue;
      movements.push({
        tanggal: row.tanggal,
        jenis: 'bahan',
        material_id: acc.material_id,
        order_id: orderId,
        gudang_asal: 'Gudang Bahan',
        qty_masuk: 0,
        qty_keluar: keluar,
        sumber_transaksi: 'produksi',
        ref_id: batchId,
        catatan: null,
      });
    }
    return movements;
  }

  askClose(row: DailyRow) {
    this.rowToClose.set(row);
  }

  async confirmClose() {
    const row = this.rowToClose();
    if (!row || !row.order_id) return;
    const qtyInt = Math.round(this.totalOf(row));
    if (qtyInt <= 0) {
      this.rowToClose.set(null);
      this.errorMsg.set('Total output masih 0 — isi output per jam dulu sebelum tutup hari.');
      return;
    }

    this.busy.set(true);
    const { data, error } = await supabase
      .from('production_batches')
      .insert({
        tanggal: row.tanggal,
        order_id: row.order_id,
        qty_selesai: qtyInt,
        warna: row.warna ?? null,
        catatan: `Output per jam Line ${row.lines?.nama ?? '-'}`,
      })
      .select('id')
      .single();
    if (error) {
      this.busy.set(false);
      this.rowToClose.set(null);
      this.errorMsg.set('Gagal menutup hari: ' + error.message);
      return;
    }
    const batchId = (data as { id: string }).id;
    const movements = this.buildMovements(batchId, row, qtyInt, row.warna ?? null);
    const { error: movErr } = await supabase.from('stock_movements').insert(movements);
    if (movErr) {
      this.busy.set(false);
      this.rowToClose.set(null);
      this.errorMsg.set('Produksi tersimpan, tapi mutasi stok gagal: ' + movErr.message);
      return;
    }
    const { error: updErr } = await supabase
      .from('production_daily')
      .update({ status: 'tutup', production_batch_id: batchId })
      .eq('id', row.id);
    this.busy.set(false);
    this.rowToClose.set(null);
    if (updErr) {
      this.errorMsg.set('Mutasi stok tersimpan, tapi status baris gagal diubah: ' + updErr.message);
      return;
    }
    await this.loadData();
  }

  askReopen(row: DailyRow) {
    this.rowToReopen.set(row);
  }

  async confirmReopen() {
    const row = this.rowToReopen();
    if (!row || !row.production_batch_id || !row.order_id) return;
    const qtyInt = Math.round(this.totalOf(row));
    const wip = this.wipStockOf(row.order_id, row.warna ?? null);
    if (wip < qtyInt) {
      this.rowToReopen.set(null);
      this.errorMsg.set(
        `Tidak bisa dibuka kembali: hasil hari ini sudah dipakai Finishing & QC (sisa WIP ${this.formatNum(wip)} dari ${this.formatNum(qtyInt)} pcs).`,
      );
      return;
    }

    this.busy.set(true);
    const { error: movErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('ref_id', row.production_batch_id);
    if (movErr) {
      this.busy.set(false);
      this.rowToReopen.set(null);
      this.errorMsg.set('Gagal mengembalikan mutasi stok: ' + movErr.message);
      return;
    }
    const { error: batchErr } = await supabase
      .from('production_batches')
      .delete()
      .eq('id', row.production_batch_id);
    if (batchErr) {
      this.busy.set(false);
      this.rowToReopen.set(null);
      this.errorMsg.set('Mutasi stok sudah dikembalikan, tapi gagal menghapus produksi: ' + batchErr.message);
      return;
    }
    const { error: updErr } = await supabase
      .from('production_daily')
      .update({ status: 'tutup', production_batch_id: null })
      .eq('id', row.id);
    this.busy.set(false);
    this.rowToReopen.set(null);
    if (updErr) {
      this.errorMsg.set('Produksi sudah ditarik, tapi status baris gagal diubah: ' + updErr.message);
      return;
    }
    await this.loadData();
  }

  askDelete(row: DailyRow) {
    this.rowToDelete.set(row);
  }

  async confirmDelete() {
    const row = this.rowToDelete();
    if (!row) return;
    this.busy.set(true);
    const { error } = await supabase.from('production_daily').delete().eq('id', row.id);
    this.busy.set(false);
    this.rowToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus baris: ' + error.message);
      return;
    }
    await this.loadData();
  }

  animateFormIn() {
    if (!document.querySelector('.hourly-form-panel')) return;
    animate('.hourly-form-panel', {
      opacity: [0, 1],
      y: [-12, 0],
      duration: 380,
      ease: 'outQuad',
    });
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 4 });
  }

  formatPct(n: number): string {
    return (n * 100).toLocaleString('id-ID', { maximumFractionDigits: 2 }) + '%';
  }

  parseNum(s: string): number | null {
    const t = s.replace(/\s/g, '');
    if (t === '') return null;
    let normalized: string;
    if (t.includes(',')) {
      normalized = t.replace(/\./g, '').replace(',', '.');
    } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
      normalized = t.replace(/\./g, '');
    } else {
      normalized = t;
    }
    const n = Number(normalized);
    return Number.isNaN(n) ? null : n;
  }

  onQtyInput(event: Event) {
    const input = event.target as HTMLInputElement;
    const raw = input.value;
    const cursor = input.selectionStart ?? raw.length;
    const charsBeforeCursor = raw.slice(0, cursor).replace(/[^0-9,]/g, '').length;

    const commaIdx = raw.indexOf(',');
    let intPart = commaIdx >= 0 ? raw.slice(0, commaIdx) : raw;
    const decPart = commaIdx >= 0 ? raw.slice(commaIdx + 1).replace(/\D/g, '') : null;
    intPart = intPart.replace(/\D/g, '');
    const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const formatted = decPart !== null ? formattedInt + ',' + decPart : formattedInt;

    input.value = formatted;

    let pos = 0;
    let seen = 0;
    while (pos < formatted.length && seen < charsBeforeCursor) {
      if (/[0-9,]/.test(formatted[pos])) seen++;
      pos++;
    }
    input.setSelectionRange(pos, pos);
  }
}