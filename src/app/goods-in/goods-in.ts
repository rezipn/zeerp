import { Component, OnInit, computed, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';

interface Supplier {
  id: string;
  nama: string;
}

interface MaterialRef {
  id: string;
  kode: string;
  nama: string;
  satuan: string;
}

interface GoodsInRow {
  id: string;
  tanggal: string;
  supplier_id: string | null;
  material_id: string;
  qty: number;
  satuan: string | null;
  no_lot: string | null;
  ref_dokumen: string | null;
  gudang: string | null;
  rak: string | null;
  catatan: string | null;
  created_at: string;
  suppliers: Supplier | null;
  materials: MaterialRef | null;
}

interface StockSum {
  material_id: string;
  gudang: string | null;
  rak: string | null;
  qty_masuk: number;
  qty_keluar: number;
}

@Component({
  imports: [Loader],
  selector: 'app-goods-in',
  styleUrl: './goods-in.scss',
  templateUrl: './goods-in.html',
})
export class GoodsIn implements OnInit {
  receipts = signal<GoodsInRow[]>([]);
  suppliers = signal<Supplier[]>([]);
  materials = signal<MaterialRef[]>([]);
  stockSums = signal<StockSum[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar penerimaan
q = signal('');
fGudangFilter = signal('');
tglDari = signal('');
tglSampai = signal('');

filteredReceipts = computed(() => {
  const k = this.q().trim().toLowerCase();
  const g = this.fGudangFilter();
  const dari = this.tglDari();
  const sampai = this.tglSampai();
  return this.receipts().filter((r) => {
    const teks = `${r.suppliers?.nama ?? ''} ${r.materials?.kode ?? ''} ${r.materials?.nama ?? ''} ${r.no_lot ?? ''} ${r.ref_dokumen ?? ''} ${r.rak ?? ''} ${r.gudang ?? ''}`.toLowerCase();
    if (k && !teks.includes(k)) return false;
    if (g && r.gudang !== g) return false;
    if (dari && r.tanggal < dari) return false;
    if (sampai && r.tanggal > sampai) return false;
    return true;
  });
});

resetFilter() {
  this.q.set('');
  this.fGudangFilter.set('');
  this.tglDari.set('');
  this.tglSampai.set('');
}

  showForm = signal(false);
  saving = signal(false);
  editingId = signal<string | null>(null);
  receiptToDelete = signal<GoodsInRow | null>(null);
  deleting = signal(false);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fSupplierId = signal('');
  fSupplierBaru = signal('');
  fMaterialId = signal('');
  fQty = signal('');
  fGudang = signal('Fabric');
  fRak = signal('');
  fNoLot = signal('');
  fRefDokumen = signal('');
  fCatatan = signal('');

  selectedMaterial = computed(
    () => this.materials().find((m) => m.id === this.fMaterialId()) ?? null
  );

  editingReceipt = computed(
    () => this.receipts().find((r) => r.id === this.editingId()) ?? null
  );

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [receiptsRes, suppliersRes, materialsRes, stockRes] = await Promise.all([
      supabase
        .from('goods_in')
        .select('*, suppliers(nama), materials(kode, nama, satuan)')
        .order('created_at', { ascending: false }),
      supabase.from('suppliers').select('id, nama').order('nama'),
      supabase.from('materials').select('id, kode, nama, satuan').eq('aktif', true).order('kode'),
      supabase
        .from('stock_movements')
        .select('material_id, gudang, rak, qty_masuk, qty_keluar')
        .eq('jenis', 'bahan'),
    ]);

    const firstError =
      receiptsRes.error ?? suppliersRes.error ?? materialsRes.error ?? stockRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }

    this.receipts.set((receiptsRes.data ?? []) as GoodsInRow[]);
    this.suppliers.set(suppliersRes.data ?? []);
    this.materials.set(materialsRes.data ?? []);
    this.stockSums.set((stockRes.data ?? []) as StockSum[]);
  }

  rackStock(materialId: string, gudang: string | null, rak: string | null): number {
    return this.stockSums()
      .filter(
        (s) =>
          s.material_id === materialId &&
          (s.gudang ?? null) === gudang &&
          (s.rak ?? null) === rak
      )
      .reduce((sum, s) => sum + Number(s.qty_masuk) - Number(s.qty_keluar), 0);
  }

  toggleForm() {
    const open = !this.showForm();
    this.showForm.set(open);
    if (open) {
      requestAnimationFrame(() => this.animateFormIn());
    }
  }

  startEdit(receipt: GoodsInRow) {
    this.editingId.set(receipt.id);
    this.fTanggal.set(receipt.tanggal);
    this.fSupplierId.set(receipt.supplier_id ?? '');
    this.fSupplierBaru.set('');
    this.fMaterialId.set(receipt.material_id);
    this.fQty.set(this.formatNum(Number(receipt.qty)));
    this.fGudang.set(receipt.gudang ?? 'Fabric');
    this.fRak.set(receipt.rak ?? '');
    this.fNoLot.set(receipt.no_lot ?? '');
    this.fRefDokumen.set(receipt.ref_dokumen ?? '');
    this.fCatatan.set(receipt.catatan ?? '');
    this.showForm.set(true);
    requestAnimationFrame(() => {
      this.animateFormIn();
      document.querySelector('.receipt-form-panel')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  cancelEdit() {
    this.editingId.set(null);
    this.resetForm();
    this.showForm.set(false);
  }

  resetForm() {
    this.fTanggal.set(new Date().toLocaleDateString('en-CA'));
    this.fSupplierId.set('');
    this.fSupplierBaru.set('');
    this.fMaterialId.set('');
    this.fQty.set('');
    this.fGudang.set('Fabric');
    this.fRak.set('');
    this.fNoLot.set('');
    this.fRefDokumen.set('');
    this.fCatatan.set('');
  }

  askDelete(receipt: GoodsInRow) {
    this.receiptToDelete.set(receipt);
  }

  cancelDelete() {
    this.receiptToDelete.set(null);
  }

  async confirmDelete() {
    const receipt = this.receiptToDelete();
    if (!receipt) return;

    const stok = this.rackStock(receipt.material_id, receipt.gudang, receipt.rak);
    if (stok < Number(receipt.qty)) {
      this.receiptToDelete.set(null);
      this.errorMsg.set(
        `Tidak bisa dihapus: bahan dari penerimaan ini sudah terpakai (sisa stok di ${receipt.gudang ?? '-'} Rak ${receipt.rak ?? '-'}: ${this.formatNum(stok)} dari ${this.formatNum(Number(receipt.qty))}).`
      );
      return;
    }

    this.deleting.set(true);
    const { error: movErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('ref_id', receipt.id);
    if (movErr) {
      this.deleting.set(false);
      this.receiptToDelete.set(null);
      this.errorMsg.set('Gagal menghapus mutasi stok: ' + movErr.message);
      return;
    }
    const { error } = await supabase.from('goods_in').delete().eq('id', receipt.id);
    this.deleting.set(false);
    this.receiptToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus barang masuk: ' + error.message);
      return;
    }
    if (this.editingId() === receipt.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
  }

  animateFormIn() {
    if (!document.querySelector('.receipt-form-panel')) return;
    animate('.receipt-form-panel', {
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
    return n.toLocaleString('id-ID', { maximumFractionDigits: 4 });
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

  buildMovement(receiptId: string, material: MaterialRef, qty: number, rak: string | null) {
  return {
    tanggal: this.fTanggal(),
    jenis: 'bahan',
    material_id: material.id,
    gudang_tujuan: 'Gudang Bahan',
    gudang: this.fGudang(),
    rak,
    no_lot: this.fNoLot().trim() || null,
    qty_masuk: qty,
    sumber_transaksi: 'barang_masuk',
    ref_id: receiptId,
    catatan: this.fCatatan().trim() || null,
  };
}

  async addReceipt() {
    const material = this.selectedMaterial();
    const qty = this.parseNum(this.fQty());
    if (!material || !qty || qty <= 0) return;
    const rak = this.fRak().trim().toUpperCase() || null;
    const editing = this.editingReceipt();

    // Pengaman stok: hasil akhir di rak asal tidak boleh negatif
    if (editing) {
      const stokAsal = this.rackStock(editing.material_id, editing.gudang, editing.rak);
      const sameSpot =
        editing.material_id === material.id &&
        (editing.gudang ?? null) === this.fGudang() &&
        (editing.rak ?? null) === rak;
      const stokAkhir = sameSpot
        ? stokAsal - Number(editing.qty) + qty
        : stokAsal - Number(editing.qty);
      if (stokAkhir < 0) {
        this.errorMsg.set(
          `Tidak bisa diubah: bahan dari penerimaan ini sudah terpakai (sisa stok di ${editing.gudang ?? '-'} Rak ${editing.rak ?? '-'}: ${this.formatNum(stokAsal)}).`
        );
        return;
      }
    }

    this.saving.set(true);

    let supplierId = this.fSupplierId() || null;
    const supplierBaru = this.fSupplierBaru().trim();
    if (supplierBaru) {
      const { data: sup, error: supErr } = await supabase
        .from('suppliers')
        .insert({ nama: supplierBaru })
        .select('id, nama')
        .single();
      if (supErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menambah supplier: ' + supErr.message);
        return;
      }
      supplierId = sup.id;
      this.suppliers.update((list) =>
        [...list, sup as Supplier].sort((a, b) => a.nama.localeCompare(b.nama))
      );
    }

    const payload = {
      tanggal: this.fTanggal(),
      supplier_id: supplierId,
      material_id: material.id,
      qty,
      satuan: material.satuan,
      gudang: this.fGudang(),
      rak,
      no_lot: this.fNoLot().trim() || null,
      ref_dokumen: this.fRefDokumen().trim() || null,
      catatan: this.fCatatan().trim() || null,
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
      const { error: movErr } = await supabase
        .from('stock_movements')
        .insert(this.buildMovement(editing.id, material, qty, rak));
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan mutasi stok baru: ' + movErr.message);
        return;
      }
      const { error } = await supabase.from('goods_in').update(payload).eq('id', editing.id);
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Mutasi stok sudah diganti, tapi gagal mengubah barang masuk: ' + error.message);
        return;
      }
    } else {
      const { data, error } = await supabase
        .from('goods_in')
        .insert(payload)
        .select('id')
        .single();
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan barang masuk: ' + error.message);
        return;
      }
      const receiptId = (data as { id: string }).id;
      const { error: movErr } = await supabase
        .from('stock_movements')
        .insert(this.buildMovement(receiptId, material, qty, rak));
      if (movErr) {
        this.saving.set(false);
        this.errorMsg.set('Barang masuk tersimpan, tapi mutasi stok gagal: ' + movErr.message);
        return;
      }
    }

    this.saving.set(false);
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();

    animate('.receipt-form-panel', {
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