import { Component, OnInit, computed, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';

interface OrderRef {
  id: string;
  no_order: string;
  style_id: string;
  qty_order: number;
  status: string;
  styles: { kode: string; nama: string } | null;
  buyers: { nama: string } | null;
}

interface SizeRow {
  size: string;
  qty: number;
}

interface ShipmentRow {
  id: string;
  tanggal: string;
  order_id: string;
  qty_kirim: number;
  no_sj: string | null;
  tujuan: string | null;
  alamat_tujuan: string | null;
  penerima: string | null;
  kendaraan: string | null;
  sopir: string | null;
  rincian: SizeRow[] | null;
  ref_dokumen: string | null;
  catatan: string | null;
  warna: string | null;
  created_at: string;
  orders: OrderRef | null;
}

interface MovementSum {
  order_id: string | null;
  warna: string | null;
  qty_masuk: number;
  qty_keluar: number;
}

interface PoSettings {
  id: number;
  nama_perusahaan: string;
  alamat: string | null;
  telepon: string | null;
  logo: string | null;
}

interface SizeDraft {
  size: string;
  qty: string;
}

@Component({
  imports: [Loader],
  selector: 'app-finished-goods',
  styleUrl: './finished-goods.scss',
  templateUrl: './finished-goods.html',
})
export class FinishedGoods implements OnInit {
  shipments = signal<ShipmentRow[]>([]);
  orders = signal<OrderRef[]>([]);
  fgMovements = signal<MovementSum[]>([]);
  settings = signal<PoSettings | null>(null);
  loading = signal(true);
  errorMsg = signal('');

  // Filter riwayat pengiriman (Surat Jalan)
q = signal('');
fOrderFilter = signal('');
fTglDari = signal('');
fTglSampai = signal('');

filteredShipments = computed(() => {
  const k = this.q().trim().toLowerCase();
  const o = this.fOrderFilter();
  const dari = this.fTglDari();
  const sampai = this.fTglSampai();
  return this.shipments().filter((s) => {
    if (o && s.order_id !== o) return false;
    const tgl = (s.tanggal ?? '').slice(0, 10);
    if (dari && tgl < dari) return false;
    if (sampai && tgl > sampai) return false;
    if (!k) return true;
    const teks =
      `${this.sjNumber(s)} ${s.no_sj ?? ''} ${s.orders?.no_order ?? ''} ${s.orders?.styles?.kode ?? ''} ${s.warna ?? ''} ${s.tujuan ?? ''} ${s.ref_dokumen ?? ''} ${s.catatan ?? ''}`.toLowerCase();
    return teks.includes(k);
  });
});

resetFilter() {
  this.q.set('');
  this.fOrderFilter.set('');
  this.fTglDari.set('');
  this.fTglSampai.set('');
}

  showForm = signal(false);
  detailView = signal(false);
  saving = signal(false);
  editingId = signal<string | null>(null);
  shipmentToDelete = signal<ShipmentRow | null>(null);
  deleting = signal(false);
  printShipment = signal<ShipmentRow | null>(null);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fNoSj = signal('');
  fOrderId = signal('');
  fQty = signal('');
  fTujuan = signal('');
  fAlamatTujuan = signal('');
  fPenerima = signal('');
  fKendaraan = signal('');
  fSopir = signal('');
  fRefDokumen = signal('');
  fCatatan = signal('');
  fWarna = signal('');
  orderWarnaList = signal<string[]>([]);
  sizes = signal<SizeDraft[]>([{ size: '', qty: '' }]);

  fgStock = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.fgMovements()) {
      if (!m.order_id) continue;
      map.set(m.order_id, (map.get(m.order_id) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  // Stok FG per warna: kunci (order, warna). Warna kosong = pool lama (null).
  fgStockWarna = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.fgMovements()) {
      if (!m.order_id) continue;
      const key = `${m.order_id}|${m.warna ?? ''}`;
      map.set(key, (map.get(key) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  fgWarnaRows(orderId: string): { warna: string; fg: number }[] {
    const rows: { warna: string; fg: number }[] = [];
    for (const [key, fg] of this.fgStockWarna()) {
      const [id, warna] = key.split('|');
      if (id === orderId && warna) rows.push({ warna, fg });
    }
    return rows.sort((a, b) => a.warna.localeCompare(b.warna));
  }

  shippedTotal = computed(() => {
    const map = new Map<string, number>();
    for (const s of this.shipments()) {
      map.set(s.order_id, (map.get(s.order_id) ?? 0) + Number(s.qty_kirim));
    }
    return map;
  });

  fgRows = computed(() =>
    this.orders()
      .filter((o) => this.fgStock().has(o.id))
      .map((o) => ({
        ...o,
        fg: this.fgStock().get(o.id) ?? 0,
        terkirim: this.shippedTotal().get(o.id) ?? 0,
      })),
  );

  selectedOrder = computed(() => this.orders().find((o) => o.id === this.fOrderId()) ?? null);

  editingShipment = computed(
    () => this.shipments().find((s) => s.id === this.editingId()) ?? null,
  );

  fgAvailable = computed(() => {
    const id = this.fOrderId();
    if (!id) return null;
    return this.fgStockWarna().get(`${id}|${this.fWarna().trim() || ''}`) ?? 0;
  });

  totalSize = computed(() =>
    this.sizes().reduce((sum, r) => sum + (this.parseNum(r.qty) ?? 0), 0),
  );

  hasSizes = computed(() => this.sizes().some((r) => r.size.trim() || r.qty.trim()));

  async ngOnInit() {
    window.addEventListener('afterprint', () => this.printShipment.set(null));
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [shipmentsRes, ordersRes, fgRes, settingsRes] = await Promise.all([
      supabase
        .from('shipments')
        .select(
          '*, orders(no_order, style_id, qty_order, status, styles(kode, nama), buyers(nama))',
        )
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, no_order, style_id, qty_order, status, styles(kode, nama), buyers(nama)')
        .order('created_at', { ascending: false }),
      supabase.from('stock_movements').select('order_id, warna, qty_masuk, qty_keluar').eq('jenis', 'fg'),
      supabase.from('po_settings').select('*').eq('id', 1).single(),
    ]);

    if (shipmentsRes.error || ordersRes.error || fgRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' +
          (shipmentsRes.error?.message ?? ordersRes.error?.message ?? fgRes.error?.message),
      );
      return;
    }

    this.shipments.set((shipmentsRes.data ?? []) as ShipmentRow[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    this.fgMovements.set((fgRes.data ?? []) as MovementSum[]);
    if (!settingsRes.error) this.settings.set(settingsRes.data as PoSettings);
  }

  async refreshOrderStatus(orderId: string) {
    const order = this.orders().find((o) => o.id === orderId);
    if (!order) return;
    const total = this.shippedTotal().get(orderId) ?? 0;
    const shouldBe =
      total >= Number(order.qty_order)
        ? 'Selesai'
        : order.status === 'Selesai'
          ? 'Finishing'
          : order.status;
    if (shouldBe !== order.status) {
      await supabase.from('orders').update({ status: shouldBe }).eq('id', orderId);
      this.orders.update((list) =>
        list.map((o) => (o.id === orderId ? { ...o, status: shouldBe } : o)),
      );
    }
  }

  nextSjNumber(): string {
    const d = this.fTanggal().replace(/-/g, '');
    const count = this.shipments().filter((s) => s.tanggal === this.fTanggal()).length;
    return `SJ-${d}-${String(count + 1).padStart(3, '0')}`;
  }

  onTanggalChange(value: string) {
    this.fTanggal.set(value);
    if (!this.editingId()) this.fNoSj.set(this.nextSjNumber());
  }

  toggleForm() {
    if (this.detailView()) {
      this.exitDetail();
    } else {
      this.enterDetail();
    }
  }

  enterDetail(orderId?: string) {
    if (orderId) {
      void this.onOrderChange(orderId);
    } else if (this.fOrderId()) {
      void this.onOrderChange(this.fOrderId());
    }
    if (!this.fNoSj()) this.fNoSj.set(this.nextSjNumber());
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  exitDetail() {
    this.detailView.set(false);
    this.showForm.set(false);
    this.editingId.set(null);
    this.resetForm();
    this.fOrderId.set('');
    this.fTujuan.set('');
    this.orderWarnaList.set([]);
  }

  pickOrder(id: string) {
    this.enterDetail(id);
  }

  async onOrderChange(orderId: string) {
    this.fOrderId.set(orderId);
    const order = this.orders().find((o) => o.id === orderId);
    if (order?.buyers?.nama && !this.fTujuan()) {
      this.fTujuan.set(order.buyers.nama);
    }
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

  startEdit(s: ShipmentRow) {
    this.editingId.set(s.id);
    this.fTanggal.set(s.tanggal);
    this.fNoSj.set(s.no_sj ?? s.ref_dokumen ?? '');
    this.fOrderId.set(s.order_id);
    this.fQty.set(this.formatNum(Number(s.qty_kirim)));
    this.fTujuan.set(s.tujuan ?? '');
    this.fAlamatTujuan.set(s.alamat_tujuan ?? '');
    this.fPenerima.set(s.penerima ?? '');
    this.fKendaraan.set(s.kendaraan ?? '');
    this.fSopir.set(s.sopir ?? '');
    this.fRefDokumen.set(s.ref_dokumen ?? '');
    this.fCatatan.set(s.catatan ?? '');
    this.fWarna.set(s.warna ?? '');
    void this.onOrderChange(s.order_id);
    this.sizes.set(
      s.rincian && s.rincian.length > 0
        ? s.rincian.map((r) => ({ size: r.size, qty: this.formatNum(Number(r.qty)) }))
        : [{ size: '', qty: '' }],
    );
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  cancelEdit() {
    this.exitDetail();
  }

  resetForm() {
    this.fTanggal.set(new Date().toLocaleDateString('en-CA'));
    this.fQty.set('');
    this.fNoSj.set('');
    this.fAlamatTujuan.set('');
    this.fPenerima.set('');
    this.fKendaraan.set('');
    this.fSopir.set('');
    this.fRefDokumen.set('');
    this.fCatatan.set('');
    this.fWarna.set('');
    this.sizes.set([{ size: '', qty: '' }]);
  }

  askDelete(s: ShipmentRow) {
    this.shipmentToDelete.set(s);
  }

  cancelDelete() {
    this.shipmentToDelete.set(null);
  }

  async confirmDelete() {
    const s = this.shipmentToDelete();
    if (!s) return;
    this.deleting.set(true);
    const { error: movErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('ref_id', s.id);
    if (movErr) {
      this.deleting.set(false);
      this.shipmentToDelete.set(null);
      this.errorMsg.set('Gagal menghapus mutasi stok: ' + movErr.message);
      return;
    }
    const { error } = await supabase.from('shipments').delete().eq('id', s.id);
    this.deleting.set(false);
    this.shipmentToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus pengiriman: ' + error.message);
      return;
    }
    if (this.editingId() === s.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
    await this.refreshOrderStatus(s.order_id);
  }

  addSizeRow() {
    this.sizes.update((list) => [...list, { size: '', qty: '' }]);
  }

  removeSizeRow(index: number) {
    this.sizes.update((list) => (list.length > 1 ? list.filter((_, i) => i !== index) : list));
  }

  updateSizeName(index: number, value: string) {
    this.sizes.update((list) => list.map((r, i) => (i === index ? { ...r, size: value } : r)));
  }

  updateSizeQty(index: number, event: Event) {
    this.onQtyInput(event);
    const value = (event.target as HTMLInputElement).value;
    this.sizes.update((list) => list.map((r, i) => (i === index ? { ...r, qty: value } : r)));
  }

  sjNumber(s: ShipmentRow): string {
    return s.no_sj ?? s.ref_dokumen ?? '-';
  }

  printSj(s: ShipmentRow) {
    this.printShipment.set(s);
    setTimeout(() => window.print(), 150);
  }

  printRows(s: ShipmentRow): SizeRow[] {
    if (s.rincian && s.rincian.length > 0) return s.rincian;
    return [{ size: '-', qty: Number(s.qty_kirim) }];
  }

  animateFormIn() {
    if (!document.querySelector('.shipment-form-panel')) return;
    animate('.shipment-form-panel', {
      opacity: [0, 1],
      y: [-12, 0],
      duration: 380,
      ease: 'outQuad',
    });
  }

  animateNewRow() {
    const row = document.querySelector('.batch-table tbody tr:first-child');
    if (!row) return;
    animate(row, {
      opacity: [0, 1],
      y: [10, 0],
      backgroundColor: ['rgba(59, 130, 246, 0.35)', 'rgba(59, 130, 246, 0)'],
      duration: 700,
      ease: 'outQuad',
    });
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 4 });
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

  formatDate(d: string | null): string {
    if (!d) return '-';
    return new Date(d + 'T00:00:00').toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  formatDateLong(d: string | null): string {
    if (!d) return '-';
    return new Date(d + 'T00:00:00').toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  buildMovement(shipmentId: string, orderId: string, qtyInt: number) {
    return {
      tanggal: this.fTanggal(),
      jenis: 'fg',
      material_id: null,
      order_id: orderId,
      warna: this.fWarna().trim() || null,
      gudang_asal: 'Gudang FG',
      qty_masuk: 0,
      qty_keluar: qtyInt,
      sumber_transaksi: 'pengiriman',
      ref_id: shipmentId,
      catatan: this.fRefDokumen().trim() || null,
    };
  }

  async addShipment() {
    const order = this.selectedOrder();
    const qty = this.parseNum(this.fQty());
    if (!order || !qty || qty <= 0) return;
    const qtyInt = Math.round(qty);
    const editing = this.editingShipment();

    // Pengaman stok FG per warna: saat edit, qty lama dikembalikan dulu ke stok
    // (hanya jika order dan warna sama)
    const available =
      (this.fgAvailable() ?? 0) +
      (editing &&
      editing.order_id === order.id &&
      (editing.warna ?? '') === this.fWarna().trim()
        ? Number(editing.qty_kirim)
        : 0);
    if (qtyInt > available) {
      this.errorMsg.set(
        `Qty kirim (${this.formatNum(qtyInt)}) melebihi stok FG order ini (${this.formatNum(available)} pcs).`,
      );
      return;
    }

    let rincian: SizeRow[] | null = null;
    if (this.hasSizes()) {
      const rows: SizeRow[] = [];
      for (const r of this.sizes()) {
        if (!r.size.trim() && !r.qty.trim()) continue;
        const q = this.parseNum(r.qty);
        if (!r.size.trim() || !q || q <= 0) {
          this.errorMsg.set('Rincian size belum lengkap: setiap baris size harus punya nama dan qty.');
          return;
        }
        rows.push({ size: r.size.trim(), qty: Math.round(q) });
      }
      const total = rows.reduce((sum, r) => sum + r.qty, 0);
      if (total !== qtyInt) {
        this.errorMsg.set(
          `Total rincian size (${this.formatNum(total)}) harus sama dengan Qty Kirim (${this.formatNum(qtyInt)}).`,
        );
        return;
      }
      rincian = rows;
    }

    this.saving.set(true);

    const payload = {
      tanggal: this.fTanggal(),
      order_id: order.id,
      qty_kirim: qtyInt,
      no_sj: this.fNoSj().trim() || this.nextSjNumber(),
      tujuan: this.fTujuan().trim() || null,
      alamat_tujuan: this.fAlamatTujuan().trim() || null,
      penerima: this.fPenerima().trim() || null,
      kendaraan: this.fKendaraan().trim() || null,
      sopir: this.fSopir().trim() || null,
      rincian,
      ref_dokumen: this.fRefDokumen().trim() || null,
      catatan: this.fCatatan().trim() || null,
      warna: this.fWarna().trim() || null,
    };

    const oldOrderId = editing?.order_id ?? null;

    if (editing) {
      const { error: delErr } = await supabase
        .from('stock_movements')
        .delete()
        .eq('ref_id', editing.id);
      if (delErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal mengganti mutasi stok lama: ' + delErr.message);
        return;
      }
      const { error: movErr } = await supabase
        .from('stock_movements')
        .insert(this.buildMovement(editing.id, order.id, qtyInt));
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan mutasi stok baru: ' + movErr.message);
        return;
      }
      const { error } = await supabase.from('shipments').update(payload).eq('id', editing.id);
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Mutasi stok sudah diganti, tapi gagal mengubah pengiriman: ' + error.message);
        return;
      }
    } else {
      const { data, error } = await supabase
        .from('shipments')
        .insert(payload)
        .select('id')
        .single();
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan pengiriman: ' + error.message);
        return;
      }
      const shipmentId = (data as { id: string }).id;
      const { error: movErr } = await supabase
        .from('stock_movements')
        .insert(this.buildMovement(shipmentId, order.id, qtyInt));
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Pengiriman tersimpan, tapi mutasi stok gagal: ' + movErr.message);
        return;
      }
    }

    this.saving.set(false);
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();
    await this.refreshOrderStatus(order.id);
    if (oldOrderId && oldOrderId !== order.id) await this.refreshOrderStatus(oldOrderId);

    animate('.shipment-form-panel', {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(() => {
      this.exitDetail();
      if (!editing) requestAnimationFrame(() => this.animateNewRow());
    }, 220);
  }
}