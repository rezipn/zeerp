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

interface MaterialRef {
  id: string;
  kode: string;
  nama: string;
  satuan: string;
  warna: string | null;
}

interface CuttingRow {
  id: string;
  tanggal: string;
  order_id: string;
  material_id: string;
  qty_bahan_terpakai: number;
  qty_hasil: number;
  rincian: string | null;
  sisa_bahan: number;
  catatan: string | null;
  warna: string | null;
  created_at: string;
  orders: OrderRef | null;
  materials: MaterialRef | null;
}

interface StockSum {
  material_id: string;
  gudang: string | null;
  rak: string | null;
  no_lot: string | null;
  qty_masuk: number;
  qty_keluar: number;
}

interface RackOption {
  gudang: string | null;
  rak: string | null;
  noLot: string | null;
  qty: number;
  key: string;
  label: string;
}

interface OutputDraft {
  nama: string;
  qty: string;
}

interface PanelOutRow {
  ref_id: string | null;
  bagian: string | null;
  qty_masuk: number;
}

interface PanelAllRow {
  order_id: string | null;
  bagian: string | null;
  qty_masuk: number;
  qty_keluar: number;
}

interface BatchMoveRow {
  ref_id: string | null;
  gudang: string | null;
  rak: string | null;
  no_lot: string | null;
  qty_keluar: number;
}

interface PartQty {
  bagian: string;
  qty: number;
}

@Component({
  imports: [Loader],
  selector: 'app-cutting',
  styleUrl: './cutting.scss',
  templateUrl: './cutting.html',
})
export class Cutting implements OnInit {
  batches = signal<CuttingRow[]>([]);
  orders = signal<OrderRef[]>([]);
  materials = signal<MaterialRef[]>([]);
  stockSums = signal<StockSum[]>([]);
  panelOut = signal<PanelOutRow[]>([]);
  panelAll = signal<PanelAllRow[]>([]);
  batchMoves = signal<BatchMoveRow[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar cutting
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
        `${b.orders?.no_order ?? ''} ${b.orders?.styles?.kode ?? ''} ${b.materials?.kode ?? ''} ${b.materials?.nama ?? ''} ${b.warna ?? ''} ${b.rincian ?? ''}`.toLowerCase();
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
  saving = signal(false);
  editingId = signal<string | null>(null);
  batchToDelete = signal<CuttingRow | null>(null);
  deleting = signal(false);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fOrderId = signal('');
  fMaterialId = signal('');
  fLokasi = signal('');
  fTerpakai = signal('');
  outputs = signal<OutputDraft[]>([{ nama: '', qty: '' }]);
  fRincian = signal('');
  fSisa = signal('');
  fCatatan = signal('');
  fWarna = signal('');
  orderWarnaList = signal<string[]>([]);

  selectedMaterial = computed(
    () => this.materials().find((m) => m.id === this.fMaterialId()) ?? null
  );

  editingBatch = computed(
    () => this.batches().find((b) => b.id === this.editingId()) ?? null
  );

  availableStock = computed(() => {
    const id = this.fMaterialId();
    if (!id) return null;
    return this.stockSums()
      .filter((s) => s.material_id === id)
      .reduce((sum, s) => sum + Number(s.qty_masuk) - Number(s.qty_keluar), 0);
  });

  rackOptions = computed<RackOption[]>(() => {
    const id = this.fMaterialId();
    if (!id) return [];
    const map = new Map<string, RackOption>();
    for (const s of this.stockSums()) {
      if (s.material_id !== id) continue;
      const gudang = s.gudang ?? null;
      const rak = s.rak ?? null;
      const noLot = s.no_lot?.trim() ? s.no_lot.trim() : null;
      const key = `${gudang ?? ''}|${rak ?? ''}|${noLot ?? ''}`;
      const qty = Number(s.qty_masuk) - Number(s.qty_keluar);
      const existing = map.get(key);
      if (existing) {
        existing.qty += qty;
      } else {
        map.set(key, {
          gudang,
          rak,
          noLot,
          qty,
          key,
          label:
            (gudang ? `${gudang} — Rak ${rak ?? '-'}` : 'Tanpa Lokasi') +
            (noLot ? ` · Lot ${noLot}` : ''),
        });
      }
    }
    // Saat edit, rak asal tetap ditampilkan walau stoknya sekarang 0
    const orig = this.originalMove();
    if (orig) {
      const origLot = orig.no_lot?.trim() ? orig.no_lot.trim() : null;
      const key = `${orig.gudang ?? ''}|${orig.rak ?? ''}|${origLot ?? ''}`;
      if (!map.has(key)) {
        map.set(key, {
          gudang: orig.gudang,
          rak: orig.rak,
          noLot: origLot,
          qty: 0,
          key,
          label:
            (orig.gudang ? `${orig.gudang} — Rak ${orig.rak ?? '-'}` : 'Tanpa Lokasi') +
            (origLot ? ` · Lot ${origLot}` : ''),
        });
      }
    }
    return [...map.values()]
      .filter((o) => o.qty > 0 || o.key === this.fLokasi())
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  selectedRack = computed(
    () => this.rackOptions().find((o) => o.key === this.fLokasi()) ?? null
  );

  originalMove = computed(() => {
    const id = this.editingId();
    if (!id) return null;
    return this.batchMoves().find((m) => m.ref_id === id) ?? null;
  });

  // Stok rak yang boleh dipakai: saat edit di rak asal, bahan lama dianggap kembali dulu
  effectiveRackQty = computed(() => {
    const rack = this.selectedRack();
    if (!rack) return null;
    const batch = this.editingBatch();
    const orig = this.originalMove();
    if (batch && orig) {
      const origLot = orig.no_lot?.trim() ? orig.no_lot.trim() : null;
      const origKey = `${orig.gudang ?? ''}|${orig.rak ?? ''}|${origLot ?? ''}`;
      if (origKey === rack.key) {
        return rack.qty + Number(batch.qty_bahan_terpakai) - Number(batch.sisa_bahan);
      }
    }
    return rack.qty;
  });

  mergedOutputs = computed<PartQty[]>(() => {
    const map = new Map<string, PartQty>();
    for (const row of this.outputs()) {
      const nama = row.nama.trim();
      const qty = this.parseNum(row.qty);
      if (!nama || !qty || qty <= 0) continue;
      const key = nama.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.qty += Math.round(qty);
      } else {
        map.set(key, { bagian: nama, qty: Math.round(qty) });
      }
    }
    return [...map.values()];
  });

  totalHasil = computed(() => this.mergedOutputs().reduce((sum, o) => sum + o.qty, 0));

  hasValidOutput = computed(() => this.mergedOutputs().length > 0);

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [batchesRes, ordersRes, materialsRes, stockRes, panelRes, panelAllRes, movesRes] =
      await Promise.all([
        supabase
          .from('cutting_batches')
          .select('*, orders(no_order, style_id, status, styles(kode, nama)), materials(kode, nama, satuan)')
          .order('created_at', { ascending: false }),
        supabase
          .from('orders')
          .select('id, no_order, style_id, status, styles(kode, nama)')
          .order('created_at', { ascending: false }),
        supabase.from('materials').select('id, kode, nama, satuan, warna').eq('aktif', true).order('kode'),
        supabase
          .from('stock_movements')
          .select('material_id, gudang, rak, no_lot, qty_masuk, qty_keluar')
          .eq('jenis', 'bahan'),
        supabase
          .from('stock_movements')
          .select('ref_id, bagian, qty_masuk')
          .eq('jenis', 'panel')
          .eq('sumber_transaksi', 'cutting'),
        supabase
          .from('stock_movements')
          .select('order_id, bagian, qty_masuk, qty_keluar')
          .eq('jenis', 'panel'),
        supabase
          .from('stock_movements')
          .select('ref_id, gudang, rak, no_lot, qty_keluar')
          .eq('jenis', 'bahan')
          .eq('sumber_transaksi', 'cutting')
          .gt('qty_keluar', 0),
      ]);

    const firstError =
      batchesRes.error ??
      ordersRes.error ??
      materialsRes.error ??
      stockRes.error ??
      panelRes.error ??
      panelAllRes.error ??
      movesRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }

    this.batches.set((batchesRes.data ?? []) as CuttingRow[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    this.materials.set(materialsRes.data ?? []);
    this.stockSums.set((stockRes.data ?? []) as StockSum[]);
    this.panelOut.set((panelRes.data ?? []) as PanelOutRow[]);
    this.panelAll.set((panelAllRes.data ?? []) as PanelAllRow[]);
    this.batchMoves.set((movesRes.data ?? []) as BatchMoveRow[]);
  }

  batchOutputs(batchId: string): PartQty[] {
    const map = new Map<string, PartQty>();
    for (const m of this.panelOut()) {
      if (m.ref_id !== batchId) continue;
      const bagian = m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum';
      const existing = map.get(bagian);
      if (existing) {
        existing.qty += Number(m.qty_masuk);
      } else {
        map.set(bagian, { bagian, qty: Number(m.qty_masuk) });
      }
    }
    return [...map.values()].sort((a, b) => a.bagian.localeCompare(b.bagian));
  }

  panelStockOf(orderId: string, bagian: string): number {
    return this.panelAll()
      .filter(
        (m) =>
          m.order_id === orderId &&
          (m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum') === bagian
      )
      .reduce((sum, m) => sum + Number(m.qty_masuk) - Number(m.qty_keluar), 0);
  }

  addOutputRow() {
    this.outputs.update((list) => [...list, { nama: '', qty: '' }]);
  }

  removeOutputRow(index: number) {
    this.outputs.update((list) =>
      list.length <= 1 ? [{ nama: '', qty: '' }] : list.filter((_, i) => i !== index)
    );
  }

  updateOutputNama(index: number, value: string) {
    this.outputs.update((list) =>
      list.map((row, i) => (i === index ? { ...row, nama: value } : row))
    );
  }

  updateOutputQty(index: number, event: Event) {
    this.onQtyInput(event);
    const value = (event.target as HTMLInputElement).value;
    this.outputs.update((list) =>
      list.map((row, i) => (i === index ? { ...row, qty: value } : row))
    );
  }

  toggleForm() {
    const open = !this.showForm();
    this.showForm.set(open);
    if (open) requestAnimationFrame(() => this.animateFormIn());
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

  onMaterialChange(materialId: string) {
    this.fMaterialId.set(materialId);
    this.fLokasi.set('');
    const m = this.materials().find((x) => x.id === materialId) ?? null;
    this.fWarna.set(m?.warna?.trim() ?? '');
  }

  async startEdit(batch: CuttingRow) {
    this.editingId.set(batch.id);
    this.fTanggal.set(batch.tanggal);
    this.fOrderId.set(batch.order_id);
    this.fMaterialId.set(batch.material_id);
    const orig = this.batchMoves().find((m) => m.ref_id === batch.id);
    const origLot = orig?.no_lot?.trim() ? orig.no_lot.trim() : null;
    this.fLokasi.set(orig ? `${orig.gudang ?? ''}|${orig.rak ?? ''}|${origLot ?? ''}` : '');
    this.fTerpakai.set(this.formatNum(Number(batch.qty_bahan_terpakai)));
    const parts = this.batchOutputs(batch.id);
    this.outputs.set(
      parts.length > 0
        ? parts.map((p) => ({ nama: p.bagian, qty: this.formatNum(p.qty) }))
        : [{ nama: '', qty: '' }]
    );
    this.fRincian.set(batch.rincian ?? '');
    this.fSisa.set(Number(batch.sisa_bahan) > 0 ? this.formatNum(Number(batch.sisa_bahan)) : '');
    this.fCatatan.set(batch.catatan ?? '');
    this.fWarna.set(batch.warna ?? '');
    await this.onOrderChange(batch.order_id);
    this.showForm.set(true);
    requestAnimationFrame(() => {
      this.animateFormIn();
      document.querySelector('.cutting-form-panel')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  cancelEdit() {
    this.editingId.set(null);
    this.resetForm();
    this.showForm.set(false);
  }

  resetForm() {
    this.fTanggal.set(new Date().toLocaleDateString('en-CA'));
    this.fOrderId.set('');
    this.fMaterialId.set('');
    this.fLokasi.set('');
    this.fTerpakai.set('');
    this.outputs.set([{ nama: '', qty: '' }]);
    this.fRincian.set('');
    this.fSisa.set('');
    this.fCatatan.set('');
    this.fWarna.set('');
    this.orderWarnaList.set([]);
  }

  askDelete(batch: CuttingRow) {
    this.batchToDelete.set(batch);
  }

  cancelDelete() {
    this.batchToDelete.set(null);
  }

  async confirmDelete() {
    const batch = this.batchToDelete();
    if (!batch) return;

    // Panel dari cutting ini tidak boleh sudah dipakai produksi
    for (const p of this.batchOutputs(batch.id)) {
      const stok = this.panelStockOf(batch.order_id, p.bagian);
      if (stok < p.qty) {
        this.batchToDelete.set(null);
        this.errorMsg.set(
          `Tidak bisa dihapus: panel "${p.bagian}" dari cutting ini sudah dipakai produksi (sisa stok ${this.formatNum(stok)} dari ${this.formatNum(p.qty)} pcs).`
        );
        return;
      }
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
    const { error } = await supabase.from('cutting_batches').delete().eq('id', batch.id);
    this.deleting.set(false);
    this.batchToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus cutting: ' + error.message);
      return;
    }
    if (this.editingId() === batch.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
  }

  animateFormIn() {
    if (!document.querySelector('.cutting-form-panel')) return;
    animate('.cutting-form-panel', {
      opacity: [0, 1],
      y: [-12, 0],
      duration: 380,
      ease: 'outQuad',
    });
  }

  animateNewRow() {
    const row = document.querySelector('tbody tr:first-child');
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

  buildMovements(
    batchId: string,
    orderId: string,
    material: MaterialRef,
    rack: RackOption,
    terpakai: number,
    parts: PartQty[],
    sisa: number,
    warna: string | null
  ): Record<string, unknown>[] {
    const movements: Record<string, unknown>[] = [
      {
        tanggal: this.fTanggal(),
        jenis: 'bahan',
        material_id: material.id,
        order_id: orderId,
        gudang_asal: 'Gudang Bahan',
        gudang: rack.gudang,
        rak: rack.rak,
        no_lot: rack.noLot,
        qty_masuk: 0,
        qty_keluar: terpakai,
        sumber_transaksi: 'cutting',
        ref_id: batchId,
        catatan: this.fCatatan().trim() || null,
      },
      ...parts.map((p) => ({
        tanggal: this.fTanggal(),
        jenis: 'panel',
        material_id: null,
        order_id: orderId,
        gudang_tujuan: 'Cutting',
        bagian: p.bagian === 'Panel Umum' ? null : p.bagian,
        warna,
        no_lot: rack.noLot,
        qty_masuk: p.qty,
        qty_keluar: 0,
        sumber_transaksi: 'cutting',
        ref_id: batchId,
        catatan: this.fRincian().trim() || null,
      })),
    ];
    if (sisa > 0) {
      movements.push({
        tanggal: this.fTanggal(),
        jenis: 'bahan',
        material_id: material.id,
        order_id: orderId,
        gudang_tujuan: 'Gudang Bahan',
        gudang: rack.gudang,
        rak: rack.rak,
        no_lot: rack.noLot,
        qty_masuk: sisa,
        qty_keluar: 0,
        sumber_transaksi: 'cutting',
        ref_id: batchId,
        catatan: 'Sisa bahan kembali',
      });
    }
    return movements;
  }

  async addCutting() {
    const order = this.orders().find((o) => o.id === this.fOrderId());
    const material = this.selectedMaterial();
    const rack = this.selectedRack();
    const terpakai = this.parseNum(this.fTerpakai());
    const parts = this.mergedOutputs();
    const totalHasil = this.totalHasil();
    const sisa = this.parseNum(this.fSisa()) ?? 0;
    if (!order || !material || !rack || !terpakai || terpakai <= 0 || parts.length === 0) return;
    const rackQty = this.effectiveRackQty() ?? rack.qty;
    if (terpakai > rackQty) {
      this.errorMsg.set(
        `Bahan terpakai (${this.formatNum(terpakai)}) melebihi stok di ${rack.label} (${this.formatNum(rackQty)} ${material.satuan}).`
      );
      return;
    }

    const editing = this.editingBatch();
    // Saat edit: panel tidak boleh dikurangi di bawah yang sudah dipakai produksi
    if (editing) {
      for (const old of this.batchOutputs(editing.id)) {
        const baru = parts.find((p) => p.bagian === old.bagian)?.qty ?? 0;
        const terpakaiProduksi = old.qty - this.panelStockOf(editing.order_id, old.bagian);
        if (baru < terpakaiProduksi) {
          this.errorMsg.set(
            `Tidak bisa diubah: panel "${old.bagian}" sudah dipakai produksi ${this.formatNum(terpakaiProduksi)} pcs, hasil baru tidak boleh kurang dari itu.`
          );
          return;
        }
      }
    }

    this.saving.set(true);
    const batchPayload = {
      tanggal: this.fTanggal(),
      order_id: order.id,
      material_id: material.id,
      qty_bahan_terpakai: terpakai,
      qty_hasil: totalHasil,
      rincian: this.fRincian().trim() || null,
      sisa_bahan: sisa,
      catatan: this.fCatatan().trim() || null,
      warna: this.fWarna().trim() || null,
    };

    let batchId: string;
    if (editing) {
      // Ganti mutasi lama dengan yang baru (hapus dulu, baru update batch)
      const { error: delErr } = await supabase
        .from('stock_movements')
        .delete()
        .eq('ref_id', editing.id);
      if (delErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal mengganti mutasi stok lama: ' + delErr.message);
        return;
      }
      const movements = this.buildMovements(editing.id, order.id, material, rack, terpakai, parts, sisa, this.fWarna().trim() || null);
      const { error: movErr } = await supabase.from('stock_movements').insert(movements);
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan mutasi stok baru: ' + movErr.message);
        return;
      }
      const { error } = await supabase
        .from('cutting_batches')
        .update(batchPayload)
        .eq('id', editing.id);
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Mutasi stok sudah diganti, tapi gagal mengubah cutting: ' + error.message);
        return;
      }
      batchId = editing.id;
    } else {
      const { data, error } = await supabase
        .from('cutting_batches')
        .insert(batchPayload)
        .select('id')
        .single();
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan cutting: ' + error.message);
        return;
      }
      batchId = (data as { id: string }).id;
      const movements = this.buildMovements(batchId, order.id, material, rack, terpakai, parts, sisa, this.fWarna().trim() || null);
      const { error: movErr } = await supabase.from('stock_movements').insert(movements);
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Cutting tersimpan, tapi mutasi stok gagal: ' + movErr.message);
        return;
      }
    }

    if (order.status === 'Baru') {
      await supabase.from('orders').update({ status: 'Cutting' }).eq('id', order.id);
    }

    this.saving.set(false);
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();

    animate('.cutting-form-panel', {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(() => {
      this.showForm.set(false);
      if (!editing) requestAnimationFrame(() => this.animateNewRow());
    }, 220);
  }
}