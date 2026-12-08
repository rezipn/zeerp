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

interface SisaMovement {
  id: string;
  tanggal: string;
  order_id: string | null;
  qty_masuk: number;
  qty_keluar: number;
  sumber_transaksi: string | null;
  catatan: string | null;
  warna: string | null;
  created_at: string;
  orders: OrderRef | null;
}

@Component({
  imports: [Loader],
  selector: 'app-leftover',
  styleUrl: './leftover.scss',
  templateUrl: './leftover.html',
})
export class Leftover implements OnInit {
  movements = signal<SisaMovement[]>([]);
  orders = signal<OrderRef[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter riwayat mutasi barang sisa
q = signal('');
fOrderFilter = signal('');
fTglDari = signal('');
fTglSampai = signal('');

filteredMovements = computed(() => {
  const k = this.q().trim().toLowerCase();
  const o = this.fOrderFilter();
  const dari = this.fTglDari();
  const sampai = this.fTglSampai();
  return this.movements().filter((m) => {
    if (o && m.order_id !== o) return false;
    const tgl = (m.tanggal ?? '').slice(0, 10);
    if (dari && tgl < dari) return false;
    if (sampai && tgl > sampai) return false;
    if (!k) return true;
    const teks =
      `${m.orders?.no_order ?? ''} ${m.orders?.styles?.kode ?? ''} ${m.warna ?? ''} ${this.sumberLabel(m.sumber_transaksi)} ${m.sumber_transaksi ?? ''} ${m.catatan ?? ''}`.toLowerCase();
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
  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fOrderId = signal('');
  fQty = signal('');
  fKeterangan = signal('');
  fWarna = signal('');
  orderWarnaList = signal<string[]>([]);

  selectedOrder = computed(() => this.orders().find((o) => o.id === this.fOrderId()) ?? null);

  sisaStock = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.movements()) {
      if (!m.order_id) continue;
      map.set(m.order_id, (map.get(m.order_id) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  // Stok sisa per warna: kunci (order, warna). Warna kosong = pool lama (null).
  sisaStockWarna = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.movements()) {
      if (!m.order_id) continue;
      const key = `${m.order_id}|${m.warna ?? ''}`;
      map.set(key, (map.get(key) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar));
    }
    return map;
  });

  sisaWarnaRows(orderId: string): { warna: string; sisa: number }[] {
    const rows: { warna: string; sisa: number }[] = [];
    for (const [key, sisa] of this.sisaStockWarna()) {
      const [id, warna] = key.split('|');
      if (id === orderId && warna) rows.push({ warna, sisa });
    }
    return rows.sort((a, b) => a.warna.localeCompare(b.warna));
  }

  sisaRows = computed(() =>
    this.orders()
      .filter((o) => this.sisaStock().has(o.id))
      .map((o) => ({ ...o, sisa: this.sisaStock().get(o.id) ?? 0 })),
  );

  sisaAvailable = computed(() => {
    const id = this.fOrderId();
    if (!id) return null;
    return this.sisaStockWarna().get(`${id}|${this.fWarna().trim() || ''}`) ?? 0;
  });

  async ngOnInit() {
    const [movRes, ordersRes] = await Promise.all([
      supabase
        .from('stock_movements')
        .select('*, orders(no_order, style_id, status, styles(kode, nama))')
        .eq('jenis', 'sisa')
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, no_order, style_id, status, styles(kode, nama)')
        .order('created_at', { ascending: false }),
    ]);

    if (movRes.error || ordersRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' + (movRes.error?.message ?? ordersRes.error?.message),
      );
      this.loading.set(false);
      return;
    }

    this.movements.set((movRes.data ?? []) as SisaMovement[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    this.loading.set(false);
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
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  exitDetail() {
    this.detailView.set(false);
    this.showForm.set(false);
    this.fOrderId.set('');
    this.fQty.set('');
    this.fKeterangan.set('');
    this.fWarna.set('');
    this.orderWarnaList.set([]);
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

  animateFormIn() {
    if (!document.querySelector('.sisa-form-panel')) return;
    animate('.sisa-form-panel', {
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

  isPositive(n: number): boolean {
    return Number(n) > 0;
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

  sumberLabel(s: string | null): string {
    if (s === 'qc') return 'Reject QC';
    if (s === 'pengeluaran_sisa') return 'Pengeluaran';
    return s ?? '-';
  }

  async addOut() {
    const qty = this.parseNum(this.fQty());
    if (!this.fOrderId() || !qty || qty <= 0) return;
    const qtyInt = Math.round(qty);
    const available = this.sisaAvailable() ?? 0;
    if (qtyInt > available) {
      this.errorMsg.set(
        `Qty keluar (${this.formatNum(qtyInt)}) melebihi stok sisa order ini (${this.formatNum(available)} pcs).`,
      );
      return;
    }
    this.saving.set(true);

    const { data, error } = await supabase
      .from('stock_movements')
      .insert({
        tanggal: this.fTanggal(),
        jenis: 'sisa',
        material_id: null,
        order_id: this.fOrderId(),
        warna: this.fWarna().trim() || null,
        gudang_asal: 'Gudang Barang Sisa',
        qty_masuk: 0,
        qty_keluar: qtyInt,
        sumber_transaksi: 'pengeluaran_sisa',
        catatan: this.fKeterangan().trim() || null,
      })
      .select('*, orders(no_order, style_id, status, styles(kode, nama))')
      .single();

    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menyimpan pengeluaran: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.movements.update((list) => [data as SisaMovement, ...list]);

    this.fQty.set('');
    this.fKeterangan.set('');
    this.fWarna.set('');

    animate('.sisa-form-panel', {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(() => {
      this.exitDetail();
      requestAnimationFrame(() => this.animateNewRow());
    }, 220);
  }
}