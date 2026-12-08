import { Component, OnInit, computed, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';

interface OrderRef {
  id: string;
  no_order: string;
  style_id: string;
  status: string;
  styles: { kode: string; nama: string } | null;
}

interface BomRef {
  id: string;
  style_id: string;
  material_id: string;
  kebutuhan_per_pcs: number | null;
  materials: { kode: string; nama: string; jenis: string | null; satuan: string };
}

interface ProductionRow {
  id: string;
  tanggal: string;
  order_id: string;
  qty_selesai: number;
  catatan: string | null;
  warna: string | null;
  created_at: string;
  orders: OrderRef | null;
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

interface PartQty {
  bagian: string;
  qty: number;
}

@Component({
  imports: [Loader],
  selector: 'app-production',
  styleUrl: './production.scss',
  templateUrl: './production.html',
})
export class Production implements OnInit {
  batches = signal<ProductionRow[]>([]);
  orders = signal<OrderRef[]>([]);
  bomItems = signal<BomRef[]>([]);
  panelMovements = signal<MovementSum[]>([]);
  bahanMovements = signal<MovementSum[]>([]);
  wipMovements = signal<MovementSum[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter riwayat produksi
q = signal('');
fOrderFilter = signal('');
fTglDari = signal('');
fTglSampai = signal('');

filteredBatches = computed(() => {
  const k = this.q().trim().toLowerCase();
  const o = this.fOrderFilter();
  const dari = this.fTglDari();
  const sampai = this.fTglSampai();
  return this.batches().filter((b) => {
    if (o && b.order_id !== o) return false;
    const tgl = (b.tanggal ?? '').slice(0, 10);
    if (dari && tgl < dari) return false;
    if (sampai && tgl > sampai) return false;
    if (!k) return true;
    const teks =
      `${b.orders?.no_order ?? ''} ${b.orders?.styles?.kode ?? ''} ${b.warna ?? ''} ${b.catatan ?? ''}`.toLowerCase();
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
  batchToDelete = signal<ProductionRow | null>(null);
  deleting = signal(false);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fOrderId = signal('');
  fQty = signal('');
  fCatatan = signal('');
  fWarna = signal('');
  orderWarnaList = signal<string[]>([]);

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

  partsOf(orderId: string): PartQty[] {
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

  partsOfWarna(orderId: string, warna: string | null): PartQty[] {
    const parts = this.panelByPartWarna().get(`${orderId}|${warna ?? ''}`);
    if (!parts) return [];
    return [...parts.entries()]
      .map(([bagian, qty]) => ({ bagian, qty }))
      .sort((a, b) => a.bagian.localeCompare(b.bagian));
  }

  setsOf(orderId: string): number {
    const parts = this.partsOf(orderId);
    if (parts.length === 0) return 0;
    return Math.max(0, Math.min(...parts.map((p) => p.qty)));
  }

  limitingPartOf(orderId: string): PartQty | null {
    const parts = this.partsOf(orderId);
    if (parts.length === 0) return null;
    return parts.reduce((min, p) => (p.qty < min.qty ? p : min), parts[0]);
  }

  wipStockOf(orderId: string, warna: string | null): number {
    return this.wipMovements()
      .filter((m) => m.order_id === orderId && (m.warna ?? '') === (warna ?? ''))
      .reduce((sum, m) => sum + Number(m.qty_masuk) - Number(m.qty_keluar), 0);
  }

  panelRows = computed(() =>
    this.orders()
      .filter((o) => this.panelByPart().has(o.id))
      .map((o) => ({
        ...o,
        sets: this.setsOf(o.id),
        total: this.partsOf(o.id).reduce((sum, p) => sum + p.qty, 0),
        parts: this.partsOf(o.id),
      })),
  );

  selectedOrder = computed(() => this.orders().find((o) => o.id === this.fOrderId()) ?? null);

  editingBatch = computed(
    () => this.batches().find((b) => b.id === this.editingId()) ?? null
  );

  selectedParts = computed(() => {
    const id = this.fOrderId();
    return id ? this.partsOf(id) : [];
  });

  // Stok panel yang tersedia untuk form: saat edit order yang sama,
  // potongan produksi lama dianggap kembali dulu (sesuai mutasi aslinya).
  availablePartsOf(orderId: string, warna: string | null): PartQty[] {
    const parts = this.partsOfWarna(orderId, warna).map((p) => ({ ...p }));
    const editing = this.editingBatch();
    if (editing && editing.order_id === orderId) {
      for (const m of this.panelMovements()) {
        if (m.ref_id !== editing.id) continue;
        if ((m.warna ?? '') !== (warna ?? '')) continue;
        const part = m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum';
        const found = parts.find((p) => p.bagian === part);
        if (found) found.qty += Number(m.qty_keluar);
        else parts.push({ bagian: part, qty: Number(m.qty_keluar) });
      }
    }
    return parts.sort((a, b) => a.bagian.localeCompare(b.bagian));
  }

  availableBahanOf(materialId: string): number {
    let stok = this.bahanStock().get(materialId) ?? 0;
    const editing = this.editingBatch();
    if (editing) {
      for (const m of this.bahanMovements()) {
        if (m.ref_id === editing.id && m.material_id === materialId) {
          stok += Number(m.qty_keluar);
        }
      }
    }
    return stok;
  }

  // Pratinjau potongan panel: qty bebas, tapi potongan per bagian
  // tidak pernah melebihi stok bagian itu (tidak ada stok minus).
  previewParts = computed(() => {
    const id = this.fOrderId();
    if (!id) return null;
    const qty = Math.round(this.parseNum(this.fQty()) ?? 0);
    return this.availablePartsOf(id, this.fWarna().trim() || null).map((p) => ({
      bagian: p.bagian,
      tersedia: p.qty,
      terpotong: Math.min(qty, Math.max(0, p.qty)),
    }));
  });

  bahanStock = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.bahanMovements()) {
      if (!m.material_id) continue;
      map.set(
        m.material_id,
        (map.get(m.material_id) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar),
      );
    }
    return map;
  });

  accessoryPreview = computed(() => {
    const order = this.selectedOrder();
    const qty = this.parseNum(this.fQty()) ?? 0;
    if (!order) return [];
    return this.bomItems()
      .filter(
        (b) =>
          b.style_id === order.style_id &&
          b.materials.jenis === 'Aksesoris' &&
          b.kebutuhan_per_pcs !== null &&
          Number(b.kebutuhan_per_pcs) > 0,
      )
      .map((b) => {
        const total = Number(b.kebutuhan_per_pcs) * qty;
        const stok = this.availableBahanOf(b.material_id);
        return {
          kode: b.materials.kode,
          nama: b.materials.nama,
          satuan: b.materials.satuan,
          perPcs: Number(b.kebutuhan_per_pcs),
          total,
          stok,
          terpotong: Math.min(total, Math.max(0, stok)),
        };
      });
  });

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [batchesRes, ordersRes, bomRes, panelRes, bahanRes, wipRes] = await Promise.all([
      supabase
        .from('production_batches')
        .select('*, orders(no_order, style_id, status, styles(kode, nama))')
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, no_order, style_id, status, styles(kode, nama)')
        .order('created_at', { ascending: false }),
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
        .select('material_id, order_id, warna, qty_masuk, qty_keluar')
        .eq('jenis', 'wip'),
    ]);

    const firstError =
      batchesRes.error ??
      ordersRes.error ??
      bomRes.error ??
      panelRes.error ??
      bahanRes.error ??
      wipRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }

    this.batches.set((batchesRes.data ?? []) as ProductionRow[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    this.bomItems.set((bomRes.data ?? []) as BomRef[]);
    this.panelMovements.set((panelRes.data ?? []) as MovementSum[]);
    this.bahanMovements.set(
      (bahanRes.data ?? []).map((m) => ({ ...m, bagian: null })) as MovementSum[],
    );
    this.wipMovements.set(
      (wipRes.data ?? []).map((m) => ({ ...m, bagian: null })) as MovementSum[],
    );
  }

  toggleForm() {
    if (this.detailView()) {
      this.exitDetail();
    } else {
      this.enterDetail();
    }
  }

  enterDetail(orderId?: string) {
    this.resetForm();
    if (orderId) void this.onOrderChange(orderId);
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  exitDetail() {
    this.editingId.set(null);
    this.resetForm();
    this.detailView.set(false);
    this.showForm.set(false);
  }

  pickOrder(id: string) {
    this.enterDetail(id);
  }

  async onOrderChange(orderId: string) {
    this.fOrderId.set(orderId);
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

  async startEdit(batch: ProductionRow) {
    this.editingId.set(batch.id);
    this.fTanggal.set(batch.tanggal);
    this.fOrderId.set(batch.order_id);
    this.fQty.set(this.formatNum(Number(batch.qty_selesai)));
    this.fCatatan.set(batch.catatan ?? '');
    this.fWarna.set(batch.warna ?? '');
    await this.onOrderChange(batch.order_id);
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => {
      this.animateFormIn();
      document.querySelector('.production-form-panel')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  cancelEdit() {
    this.exitDetail();
  }

  resetForm() {
    this.fTanggal.set(new Date().toLocaleDateString('en-CA'));
    this.fOrderId.set('');
    this.fQty.set('');
    this.fCatatan.set('');
    this.fWarna.set('');
    this.orderWarnaList.set([]);
  }

  askDelete(batch: ProductionRow) {
    this.batchToDelete.set(batch);
  }

  cancelDelete() {
    this.batchToDelete.set(null);
  }

  async confirmDelete() {
    const batch = this.batchToDelete();
    if (!batch) return;

    const wip = this.wipStockOf(batch.order_id, batch.warna ?? null);
    if (wip < Number(batch.qty_selesai)) {
      this.batchToDelete.set(null);
      this.errorMsg.set(
        `Tidak bisa dihapus: hasil produksi ini sudah dipakai Finishing & QC (sisa WIP ${this.formatNum(wip)} dari ${this.formatNum(Number(batch.qty_selesai))} pcs).`
      );
      return;
    }

    this.deleting.set(true);
    const { error: movErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('ref_id', batch.id);
    if (movErr) {
      this.deleting.set(false);
      this.batchToDelete.set(null);
      this.errorMsg.set('Gagal menghapus mutasi stok: ' + movErr.message);
      return;
    }
    const { error } = await supabase.from('production_batches').delete().eq('id', batch.id);
    this.deleting.set(false);
    this.batchToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus produksi: ' + error.message);
      return;
    }
    if (this.editingId() === batch.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
  }

  animateFormIn() {
    if (!document.querySelector('.production-form-panel')) return;
    animate('.production-form-panel', {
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

  buildMovements(batchId: string, order: OrderRef, qtyInt: number, warna: string | null): Record<string, unknown>[] {
    // Qty selesai bebas (tidak dibatasi set lengkap), tapi potongan per
    // bagian tidak pernah melebihi stok bagian itu — tidak ada stok minus.
    const parts = this.availablePartsOf(order.id, warna);
    const movements: Record<string, unknown>[] = [
      ...parts
        .map((p) => ({ bagian: p.bagian, keluar: Math.min(qtyInt, Math.max(0, p.qty)) }))
        .filter((p) => p.keluar > 0)
        .map((p) => ({
        tanggal: this.fTanggal(),
        jenis: 'panel',
        material_id: null,
        order_id: order.id,
        gudang_asal: 'Cutting',
        bagian: p.bagian === 'Panel Umum' ? null : p.bagian,
        warna,
        qty_masuk: 0,
        qty_keluar: p.keluar,
        sumber_transaksi: 'produksi',
        ref_id: batchId,
        catatan: this.fCatatan().trim() || null,
      })),
      {
        tanggal: this.fTanggal(),
        jenis: 'wip',
        material_id: null,
        order_id: order.id,
        warna,
        gudang_tujuan: 'Produksi',
        qty_masuk: qtyInt,
        qty_keluar: 0,
        sumber_transaksi: 'produksi',
        ref_id: batchId,
        catatan: this.fCatatan().trim() || null,
      },
    ];

    const accessories = this.bomItems().filter(
      (b) =>
        b.style_id === order.style_id &&
        b.materials.jenis === 'Aksesoris' &&
        b.kebutuhan_per_pcs !== null &&
        Number(b.kebutuhan_per_pcs) > 0,
    );
    for (const acc of accessories) {
      const perlu = Number(acc.kebutuhan_per_pcs) * qtyInt;
      const keluar = Math.min(perlu, Math.max(0, this.availableBahanOf(acc.material_id)));
      if (keluar <= 0) continue;
      movements.push({
        tanggal: this.fTanggal(),
        jenis: 'bahan',
        material_id: acc.material_id,
        order_id: order.id,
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

  async addProduction() {
    const order = this.selectedOrder();
    const qty = this.parseNum(this.fQty());
    if (!order || !qty || qty <= 0) return;
    const qtyInt = Math.round(qty);
    // Qty selesai bebas: tidak dibatasi set lengkap. Potongan panel &
    // aksesoris dibatasi stok masing-masing di buildMovements (anti minus).

    const editing = this.editingBatch();
    // Saat edit: qty tidak boleh dikurangi di bawah yang sudah dipakai Finishing & QC
    if (editing) {
      const oldQty = Number(editing.qty_selesai);
      const wip = this.wipStockOf(editing.order_id, editing.warna ?? null);
      const sudahQc = oldQty - wip;
      if (editing.order_id === order.id && qtyInt < sudahQc) {
        this.errorMsg.set(
          `Tidak bisa diubah: ${this.formatNum(sudahQc)} pcs dari produksi ini sudah dipakai Finishing & QC, qty baru tidak boleh kurang dari itu.`
        );
        return;
      }
      if (editing.order_id !== order.id && wip < oldQty) {
        this.errorMsg.set(
          `Tidak bisa dipindah order: hasil produksi ini sudah dipakai Finishing & QC (sisa WIP ${this.formatNum(wip)} dari ${this.formatNum(oldQty)} pcs).`
        );
        return;
      }
    }

    this.saving.set(true);
    const batchPayload = {
      tanggal: this.fTanggal(),
      order_id: order.id,
      qty_selesai: qtyInt,
      catatan: this.fCatatan().trim() || null,
      warna: this.fWarna().trim() || null,
    };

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
      const movements = this.buildMovements(editing.id, order, qtyInt, this.fWarna().trim() || null);
      const { error: movErr } = await supabase.from('stock_movements').insert(movements);
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan mutasi stok baru: ' + movErr.message);
        return;
      }
      const { error } = await supabase
        .from('production_batches')
        .update(batchPayload)
        .eq('id', editing.id);
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Mutasi stok sudah diganti, tapi gagal mengubah produksi: ' + error.message);
        return;
      }
    } else {
      const { data, error } = await supabase
        .from('production_batches')
        .insert(batchPayload)
        .select('id')
        .single();
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan produksi: ' + error.message);
        return;
      }
      const batchId = (data as { id: string }).id;
      const movements = this.buildMovements(batchId, order, qtyInt, this.fWarna().trim() || null);
      const { error: movErr } = await supabase.from('stock_movements').insert(movements);
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Produksi tersimpan, tapi mutasi stok gagal: ' + movErr.message);
        return;
      }
    }

    if (order.status === 'Baru' || order.status === 'Cutting') {
      await supabase.from('orders').update({ status: 'Produksi' }).eq('id', order.id);
    }

    this.saving.set(false);
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();

    animate('.production-form-panel', {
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