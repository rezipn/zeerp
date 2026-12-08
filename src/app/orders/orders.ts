import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';
import { ProfileService } from '../profile.service';

interface Buyer {
  id: string;
  nama: string;
}

interface StyleRef {
  id: string;
  kode: string;
  nama: string;
}

interface WarnaRow {
  warna: string;
  qty: string;
}

interface Order {
  id: string;
  no_order: string;
  buyer_id: string | null;
  style_id: string;
  qty_order: number;
  harga_pcs: number | null;
  mata_uang: string;
  rincian: string | null;
  target_selesai: string | null;
  status: string;
  catatan: string | null;
  created_at: string;
  buyers: Buyer | null;
  styles: StyleRef | null;
}

@Component({
  imports: [Loader],
  selector: 'app-orders',
  styleUrl: './orders.scss',
  templateUrl: './orders.html',
})
export class Orders implements OnInit {
  profile = inject(ProfileService);
  orders = signal<Order[]>([]);
  buyers = signal<Buyer[]>([]);
  styles = signal<StyleRef[]>([]);
  usedOrderIds = signal<Set<string>>(new Set());
  warnaByOrder = signal<Map<string, { warna: string; qty: number }[]>>(new Map());
  loading = signal(true);
  errorMsg = signal('');
  // Filter daftar: pencarian + status + rentang target selesai
  q = signal('');
  fStatus = signal('');
  tglDari = signal('');
  tglSampai = signal('');
  statusOptions = ['Baru', 'Cutting', 'Produksi', 'Finishing', 'Selesai'];

  filteredOrders = computed(() => {
    const q = this.q().trim().toLowerCase();
    const st = this.fStatus();
    const dari = this.tglDari();
    const sampai = this.tglSampai();
    return this.orders().filter((o) => {
      if (st && o.status !== st) return false;
      if (dari && (!o.target_selesai || o.target_selesai < dari)) return false;
      if (sampai && (!o.target_selesai || o.target_selesai > sampai)) return false;
      if (!q) return true;
      const hay = [o.no_order, o.buyers?.nama ?? '', o.styles?.kode ?? '', o.styles?.nama ?? '', o.status, this.warnaLabel(o.id)]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  });

  resetFilter() {
    this.q.set('');
    this.fStatus.set('');
    this.tglDari.set('');
    this.tglSampai.set('');
  }

  showForm = signal(false);
  saving = signal(false);
  editingId = signal<string | null>(null);
  orderToDelete = signal<Order | null>(null);
  deleting = signal(false);

  fNoOrder = signal('');
  fBuyerId = signal('');
  fBuyerBaru = signal('');
  fStyleId = signal('');
  fQty = signal('');
  fHarga = signal('');
  fMataUang = signal('IDR');
  fRincian = signal('');
  fTarget = signal('');
  fCatatan = signal('');

  fWarna = signal<WarnaRow[]>([]);
  totalWarna = computed(() =>
    this.fWarna().reduce((s, r) => s + (this.parseNum(r.qty) ?? 0), 0)
  );
  warnaMismatch = computed(() => {
    const qty = this.parseNum(this.fQty());
    return qty !== null && this.totalWarna() !== qty;
  });

  nextNoOrder = computed(() => {
    const nums = this.orders()
      .map((o) => /^ORD-(\d+)$/.exec(o.no_order)?.[1])
      .filter((n): n is string => !!n)
      .map(Number);
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return 'ORD-' + String(next).padStart(3, '0');
  });

  async ngOnInit() {
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [ordersRes, buyersRes, stylesRes, cuttingRes, productionRes, warnaRes] = await Promise.all([
      supabase
        .from('orders')
        .select('*, buyers(nama), styles(kode, nama)')
        .order('created_at', { ascending: false }),
      supabase.from('buyers').select('id, nama').order('nama'),
      supabase.from('styles').select('id, kode, nama').order('kode'),
      supabase.from('cutting_batches').select('order_id'),
      supabase.from('production_batches').select('order_id'),
      supabase.from('order_warna').select('order_id, warna, qty').order('warna'),
    ]);

    const firstError =
      ordersRes.error ?? buyersRes.error ?? stylesRes.error ?? cuttingRes.error ?? productionRes.error ?? warnaRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }

    this.orders.set((ordersRes.data ?? []) as Order[]);
    this.buyers.set(buyersRes.data ?? []);
    this.styles.set(stylesRes.data ?? []);
    const used = new Set<string>();
    for (const r of (cuttingRes.data ?? []) as { order_id: string }[]) used.add(r.order_id);
    for (const r of (productionRes.data ?? []) as { order_id: string }[]) used.add(r.order_id);
    this.usedOrderIds.set(used);
    const warnaMap = new Map<string, { warna: string; qty: number }[]>();
    for (const r of (warnaRes.data ?? []) as { order_id: string; warna: string; qty: number }[]) {
      const list = warnaMap.get(r.order_id) ?? [];
      list.push({ warna: r.warna, qty: Number(r.qty) });
      warnaMap.set(r.order_id, list);
    }
    this.warnaByOrder.set(warnaMap);
  }

  toggleForm() {
    const open = !this.showForm();
    this.showForm.set(open);
    if (open) {
      if (!this.editingId()) this.fNoOrder.set(this.nextNoOrder());
      requestAnimationFrame(() => this.animateFormIn());
    }
  }

  async startEdit(order: Order) {
    this.editingId.set(order.id);
    this.fNoOrder.set(order.no_order);
    this.fBuyerId.set(order.buyer_id ?? '');
    this.fBuyerBaru.set('');
    this.fStyleId.set(order.style_id);
    this.fQty.set(this.formatNum(Number(order.qty_order)));
    this.fHarga.set(order.harga_pcs !== null ? this.formatNum(Number(order.harga_pcs)) : '');
    this.fMataUang.set(order.mata_uang ?? 'IDR');
    this.fRincian.set(order.rincian ?? '');
    this.fTarget.set(order.target_selesai ?? '');
    this.fCatatan.set(order.catatan ?? '');
    const { data: warnaData } = await supabase
      .from('order_warna')
      .select('warna, qty')
      .eq('order_id', order.id)
      .order('warna');
    this.fWarna.set(
      (warnaData ?? []).map((r: { warna: string; qty: number }) => ({
        warna: r.warna,
        qty: this.formatNum(Number(r.qty)),
      }))
    );
    this.showForm.set(true);
    requestAnimationFrame(() => {
      this.animateFormIn();
      document.querySelector('.order-form-panel')?.scrollIntoView({ behavior: 'smooth' });
    });
  }

  cancelEdit() {
    this.editingId.set(null);
    this.resetForm();
    this.showForm.set(false);
  }

  resetForm() {
    this.fNoOrder.set('');
    this.fBuyerId.set('');
    this.fBuyerBaru.set('');
    this.fStyleId.set('');
    this.fQty.set('');
    this.fHarga.set('');
    this.fMataUang.set('IDR');
    this.fRincian.set('');
    this.fTarget.set('');
    this.fCatatan.set('');
    this.fWarna.set([]);
  }

  addWarnaRow() {
    this.fWarna.update((rows) => [...rows, { warna: '', qty: '' }]);
  }

  removeWarnaRow(i: number) {
    this.fWarna.update((rows) => rows.filter((_, x) => x !== i));
  }

  updateWarnaRow(i: number, patch: Partial<WarnaRow>) {
    this.fWarna.update((rows) => rows.map((r, x) => (x === i ? { ...r, ...patch } : r)));
  }

  warnaLabel(orderId: string): string {
    const list = this.warnaByOrder().get(orderId);
    if (!list || list.length === 0) return '-';
    return list.map((w) => `${w.warna} ${this.formatNum(w.qty)}`).join(', ');
  }

  askDelete(order: Order) {
    this.orderToDelete.set(order);
  }

  cancelDelete() {
    this.orderToDelete.set(null);
  }

  async confirmDelete() {
    const order = this.orderToDelete();
    if (!order) return;

    if (this.usedOrderIds().has(order.id)) {
      this.orderToDelete.set(null);
      this.errorMsg.set(
        `Tidak bisa dihapus: order ${order.no_order} sudah punya data cutting/produksi. Hapus data itu dulu kalau memang mau menghapus order ini.`
      );
      return;
    }

    this.deleting.set(true);
    const { error } = await supabase.from('orders').delete().eq('id', order.id);
    this.deleting.set(false);
    this.orderToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus order: ' + error.message);
      return;
    }
    if (this.editingId() === order.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
  }

  animateFormIn() {
    if (!document.querySelector('.order-form-panel')) return;
    animate('.order-form-panel', {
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

  formatMoney(n: number, currency: string): string {
    const num = n.toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return currency === 'USD' ? '$ ' + num : 'Rp ' + num;
  }

  nilaiOrder(o: Order): string {
    if (o.harga_pcs === null || o.harga_pcs === undefined) return '-';
    return this.formatMoney(Number(o.qty_order) * Number(o.harga_pcs), o.mata_uang ?? 'IDR');
  }

  async addOrder() {
    const noOrder = this.fNoOrder().trim();
    const styleId = this.fStyleId();
    const qty = this.parseNum(this.fQty());
    if (!noOrder || !styleId || !qty) return;

    const duplicate = this.orders().some(
      (o) => o.no_order === noOrder && o.id !== this.editingId()
    );
    if (duplicate) {
      this.errorMsg.set(`No Order "${noOrder}" sudah dipakai order lain.`);
      return;
    }

    this.saving.set(true);

    let buyerId = this.fBuyerId() || null;
    const buyerBaru = this.fBuyerBaru().trim();
    if (buyerBaru) {
      const { data: buyerData, error: buyerErr } = await supabase
        .from('buyers')
        .insert({ nama: buyerBaru })
        .select('id, nama')
        .single();
      if (buyerErr) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menambah buyer: ' + buyerErr.message);
        return;
      }
      buyerId = buyerData.id;
      this.buyers.update((list) =>
        [...list, buyerData as Buyer].sort((a, b) => a.nama.localeCompare(b.nama))
      );
    }

    const payload = {
      no_order: noOrder,
      buyer_id: buyerId,
      style_id: styleId,
      qty_order: Math.round(qty),
      harga_pcs: this.parseNum(this.fHarga()),
      mata_uang: this.fMataUang(),
      rincian: this.fRincian().trim() || null,
      target_selesai: this.fTarget() || null,
      catatan: this.fCatatan().trim() || null,
    };

    const editingId = this.editingId();
    let orderId: string | null = editingId;
    let saveError: string | null = null;

    if (editingId) {
      const { error } = await supabase.from('orders').update(payload).eq('id', editingId);
      if (error) saveError = 'Gagal menyimpan order: ' + error.message;
    } else {
      const { data, error } = await supabase.from('orders').insert(payload).select('id').single();
      if (error) saveError = 'Gagal menyimpan order: ' + error.message;
      else orderId = data.id;
    }

    // Simpan rincian warna: hapus yang lama, tulis ulang (warna yang sama digabung, tak peduli kapital)
    if (!saveError && orderId) {
      const { error: delErr } = await supabase.from('order_warna').delete().eq('order_id', orderId);
      if (delErr) {
        saveError = 'Order tersimpan, tapi gagal memperbarui rincian warna: ' + delErr.message;
      } else {
        const merged = new Map<string, { warna: string; qty: number }>();
        for (const r of this.fWarna()) {
          const nama = r.warna.trim();
          const q = Math.round(this.parseNum(r.qty) ?? 0);
          if (!nama || q <= 0) continue;
          const cur = merged.get(nama.toLowerCase());
          if (cur) cur.qty += q;
          else merged.set(nama.toLowerCase(), { warna: nama, qty: q });
        }
        const rows = [...merged.values()].map((r) => ({ order_id: orderId, warna: r.warna, qty: r.qty }));
        if (rows.length > 0) {
          const { error: insErr } = await supabase.from('order_warna').insert(rows);
          if (insErr) saveError = 'Order tersimpan, tapi gagal menyimpan rincian warna: ' + insErr.message;
        }
      }
    }

    this.saving.set(false);
    if (saveError) {
      this.errorMsg.set(saveError);
      return;
    }
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();

    animate('.order-form-panel', {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(() => {
      this.showForm.set(false);
      if (!editingId) requestAnimationFrame(() => this.animateNewRow());
    }, 220);
  }
}