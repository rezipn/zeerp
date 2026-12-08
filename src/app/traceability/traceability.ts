import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';

interface OrderFull {
  id: string;
  no_order: string;
  qty_order: number;
  rincian: string | null;
  harga_pcs: number | null;
  mata_uang: string | null;
  status: string;
  target_selesai: string | null;
  created_at: string;
  buyers: { nama: string } | null;
  styles: { kode: string; nama: string } | null;
}

interface MaterialRef {
  id: string;
  kode: string;
  nama: string;
  satuan: string;
}

interface Movement {
  id: string;
  tanggal: string;
  jenis: string;
  material_id: string | null;
  order_id: string | null;
  gudang: string | null;
  rak: string | null;
  no_lot: string | null;
  bagian: string | null;
  qty_masuk: number;
  qty_keluar: number;
  sumber_transaksi: string | null;
  ref_id: string | null;
  created_at: string;
  materials: MaterialRef | null;
}

interface CuttingBatch {
  id: string;
  tanggal: string;
  qty_bahan_terpakai: number;
  qty_hasil: number;
  rincian: string | null;
  sisa_bahan: number;
  created_at: string;
  materials: MaterialRef | null;
}

interface ProductionBatch {
  id: string;
  tanggal: string;
  qty_selesai: number;
  created_at: string;
}

interface QcBatch {
  id: string;
  tanggal: string;
  qty_lulus: number;
  qty_reject: number;
  qty_repair: number;
  alasan_reject: string | null;
  created_at: string;
}

interface ShipmentRow {
  id: string;
  tanggal: string;
  order_id: string;
  qty_kirim: number;
  no_sj: string | null;
  ref_dokumen: string | null;
  rincian: { size: string; qty: number }[] | null;
  tujuan: string | null;
  alamat_tujuan: string | null;
  penerima: string | null;
  created_at: string;
}

interface InvoiceRow {
  id: string;
  no_invoice: string;
  tanggal: string;
  qty: number;
  harga_pcs: number;
  mata_uang: string;
  subtotal: number;
  ppn_nominal: number;
  total: number;
  created_at: string;
}

interface GoodsInRow {
  id: string;
  tanggal: string;
  material_id: string;
  qty: number;
  satuan: string | null;
  no_lot: string | null;
  ref_dokumen: string | null;
  gudang: string | null;
  rak: string | null;
  created_at: string;
  suppliers: { nama: string } | null;
  materials: MaterialRef | null;
}

interface PoSettings {
  nama_perusahaan: string | null;
  alamat: string | null;
  telepon: string | null;
  logo: string | null;
  ttd1_jabatan: string | null;
  ttd1_nama: string | null;
  ttd2_jabatan: string | null;
  ttd2_nama: string | null;
}

interface BahanTerpakai {
  materialLabel: string;
  satuan: string;
  noLot: string | null;
  gudang: string | null;
  rak: string | null;
  qty: number;
  tanggal: string;
  sumberLot: string;
}

interface TimelineEvent {
  waktu: string;
  tanggal: string;
  judul: string;
  detail: string;
  tahap: string;
}

@Component({
  imports: [Loader],
  selector: 'app-traceability',
  styleUrl: './traceability.scss',
  templateUrl: './traceability.html',
})
export class Traceability implements OnInit {
  profile = inject(ProfileService);

  tab = signal<'order' | 'lot'>('order');
  detailView = signal(false);
  loading = signal(true);
  loadingDetail = signal(false);
  errorMsg = signal('');

  orders = signal<OrderFull[]>([]);
  materials = signal<MaterialRef[]>([]);
  settings = signal<PoSettings | null>(null);

  // Tab Jejak Order
  selectedOrderId = signal('');
  // Pencarian order (combo box, pola yang sama seperti di Tugas)
orderQuery = signal('');
orderOpen = signal(false);

orderOptions = computed(() => {
  const key = this.orderQuery().trim().toLowerCase();
  if (!key) return this.orders();
  return this.orders().filter((o) => {
    const label =
      `${o.no_order} ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''} ${o.buyers?.nama ?? ''}`.toLowerCase();
    return label.includes(key);
  });
});
  movements = signal<Movement[]>([]);
  cuttingBatches = signal<CuttingBatch[]>([]);
  productionBatches = signal<ProductionBatch[]>([]);
  qcBatches = signal<QcBatch[]>([]);
  shipments = signal<ShipmentRow[]>([]);
  invoices = signal<InvoiceRow[]>([]);
  goodsIns = signal<GoodsInRow[]>([]);

  // Tab Telusur Lot
  lotMaterialId = signal('');
  lotNo = signal('');
  lotMovements = signal<Movement[]>([]);
  lotGoodsIns = signal<GoodsInRow[]>([]);
  lotShipments = signal<ShipmentRow[]>([]);
  lotOrders = signal<OrderFull[]>([]);

  selectedOrder = computed(
    () => this.orders().find((o) => o.id === this.selectedOrderId()) ?? null
  );

  nilaiOrder = computed(() => {
    const o = this.selectedOrder();
    if (!o || !o.harga_pcs) return null;
    return Number(o.qty_order) * Number(o.harga_pcs);
  });

  totalTerkirim = computed(() =>
    this.shipments().reduce((s, x) => s + Number(x.qty_kirim), 0)
  );

  totalTerinvoice = computed(() =>
    this.invoices().reduce((s, x) => s + Number(x.subtotal), 0)
  );

  sisaTagihan = computed(() => {
    const o = this.selectedOrder();
    if (!o || !o.harga_pcs) return null;
    return this.totalTerkirim() * Number(o.harga_pcs) - this.totalTerinvoice();
  });

  bahanTerpakai = computed<BahanTerpakai[]>(() => {
    const rows = this.movements().filter(
      (m) => m.jenis === 'bahan' && Number(m.qty_keluar) > 0
    );
    return rows.map((m) => {
      const lot = m.no_lot?.trim() ? m.no_lot.trim() : null;
      const sumber = lot
        ? this.goodsIns()
            .filter((g) => g.material_id === m.material_id && (g.no_lot?.trim() ?? '') === lot)
            .map(
              (g) =>
                `${g.suppliers?.nama ?? '-'} · masuk ${this.formatDate(g.tanggal)}${g.ref_dokumen ? ' · ' + g.ref_dokumen : ''}`
            )
            .join('; ')
        : '';
      return {
        materialLabel: m.materials ? `${m.materials.kode} ${m.materials.nama}` : '-',
        satuan: m.materials?.satuan ?? '',
        noLot: lot,
        gudang: m.gudang,
        rak: m.rak,
        qty: Number(m.qty_keluar),
        tanggal: m.tanggal,
        sumberLot: sumber || '-',
      };
    });
  });

  cuttingOutputs = (batchId: string) =>
    this.movements()
      .filter((m) => m.jenis === 'panel' && m.ref_id === batchId)
      .map((m) => ({
        bagian: m.bagian?.trim() ? m.bagian.trim() : 'Panel Umum',
        qty: Number(m.qty_masuk),
        noLot: m.no_lot?.trim() ? m.no_lot.trim() : null,
      }));

  outputsText(batchId: string): string {
    return this.cuttingOutputs(batchId)
      .map((p) => `${p.bagian}: ${p.qty}`)
      .join(', ');
  }

  timeline = computed<TimelineEvent[]>(() => {
    const o = this.selectedOrder();
    if (!o) return [];
    const events: TimelineEvent[] = [
      {
        waktu: o.created_at,
        tanggal: o.created_at.slice(0, 10),
        judul: 'Order dibuat',
        detail: `${o.no_order} — ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}, qty ${this.formatNum(o.qty_order)} pcs`,
        tahap: 'Order',
      },
    ];
    for (const c of this.cuttingBatches()) {
      events.push({
        waktu: c.created_at,
        tanggal: c.tanggal,
        judul: 'Cutting',
        detail: `${c.materials?.kode ?? ''} terpakai ${this.formatNum(c.qty_bahan_terpakai)} ${c.materials?.satuan ?? ''} → ${this.formatNum(c.qty_hasil)} pcs panel`,
        tahap: 'Cutting',
      });
    }
    for (const p of this.productionBatches()) {
      events.push({
        waktu: p.created_at,
        tanggal: p.tanggal,
        judul: 'Produksi',
        detail: `Selesai ${this.formatNum(p.qty_selesai)} pcs`,
        tahap: 'Produksi',
      });
    }
    for (const q of this.qcBatches()) {
      events.push({
        waktu: q.created_at,
        tanggal: q.tanggal,
        judul: 'Finishing & QC',
        detail: `Lulus ${this.formatNum(q.qty_lulus)} · Repair ${this.formatNum(q.qty_repair)} · Reject ${this.formatNum(q.qty_reject)}${q.alasan_reject ? ' (' + q.alasan_reject + ')' : ''}`,
        tahap: 'QC',
      });
    }
    for (const s of this.shipments()) {
      events.push({
        waktu: s.created_at,
        tanggal: s.tanggal,
        judul: 'Pengiriman',
        detail: `${this.sjNumber(s)} — ${this.formatNum(s.qty_kirim)} pcs${s.penerima ? ' ke ' + s.penerima : ''}`,
        tahap: 'Pengiriman',
      });
    }
    for (const i of this.invoices()) {
      events.push({
        waktu: i.created_at,
        tanggal: i.tanggal,
        judul: 'Invoice',
        detail: `${i.no_invoice} — ${this.formatNum(i.qty)} pcs, total ${this.formatMoney(i.total, i.mata_uang)}`,
        tahap: 'Invoice',
      });
    }
    return events.sort((a, b) => a.waktu.localeCompare(b.waktu));
  });

  lotOptions = computed(() => {
    const id = this.lotMaterialId();
    if (!id) return [];
    const set = new Set<string>();
    for (const g of this.lotGoodsIns()) {
      if (g.material_id === id && g.no_lot?.trim()) set.add(g.no_lot.trim());
    }
    for (const m of this.lotMovements()) {
      if (m.material_id === id && m.no_lot?.trim()) set.add(m.no_lot.trim());
    }
    return [...set].sort();
  });

  lotPenerimaan = computed(() =>
    this.lotGoodsIns().filter(
      (g) => g.material_id === this.lotMaterialId() && (g.no_lot?.trim() ?? '') === this.lotNo()
    )
  );

  lotPemakaian = computed(() =>
    this.lotMovements().filter(
      (m) =>
        m.material_id === this.lotMaterialId() &&
        (m.no_lot?.trim() ?? '') === this.lotNo() &&
        m.jenis === 'bahan' &&
        Number(m.qty_keluar) > 0
    )
  );

  lotSisa = computed(() => {
    const id = this.lotMaterialId();
    const lot = this.lotNo();
    if (!id || !lot) return null;
    return this.lotMovements()
      .filter(
        (m) => m.material_id === id && (m.no_lot?.trim() ?? '') === lot && m.jenis === 'bahan'
      )
      .reduce((s, m) => s + Number(m.qty_masuk) - Number(m.qty_keluar), 0);
  });

  lotOrderIds = computed(() => [
    ...new Set(this.lotPemakaian().map((m) => m.order_id).filter((x): x is string => !!x)),
  ]);

  lotPengiriman = computed(() =>
    this.lotShipments().filter((s) => this.lotOrderIds().includes(s.order_id))
  );

  async ngOnInit() {
    await this.loadBase();
    this.loading.set(false);
  }

  async loadBase() {
    const [ordersRes, materialsRes, settingsRes, goodsRes, movesRes] = await Promise.all([
      supabase
        .from('orders')
        .select('*, buyers(nama), styles(kode, nama)')
        .order('created_at', { ascending: false }),
      supabase.from('materials').select('id, kode, nama, satuan').order('kode'),
      supabase.from('po_settings').select('*').eq('id', 1).maybeSingle(),
      supabase
        .from('goods_in')
        .select('*, suppliers(nama), materials(kode, nama, satuan)')
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_movements')
        .select('*, materials(kode, nama, satuan)')
        .not('no_lot', 'is', null)
        .order('created_at', { ascending: false }),
    ]);
    const firstError =
      ordersRes.error ?? materialsRes.error ?? settingsRes.error ?? goodsRes.error ?? movesRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat data: ' + firstError.message);
      return;
    }
    this.orders.set((ordersRes.data ?? []) as unknown as OrderFull[]);
    this.lotOrders.set((ordersRes.data ?? []) as unknown as OrderFull[]);
    this.materials.set(materialsRes.data ?? []);
    this.settings.set((settingsRes.data ?? null) as PoSettings | null);
    this.goodsIns.set((goodsRes.data ?? []) as GoodsInRow[]);
    this.lotGoodsIns.set((goodsRes.data ?? []) as GoodsInRow[]);
    this.lotMovements.set((movesRes.data ?? []) as Movement[]);

    const orderIds = [...new Set((movesRes.data ?? []).map((m: any) => m.order_id).filter(Boolean))];
    if (orderIds.length > 0) {
      const { data } = await supabase
        .from('shipments')
        .select('*')
        .in('order_id', orderIds)
        .order('created_at', { ascending: false });
      this.lotShipments.set((data ?? []) as ShipmentRow[]);
    }
  }

  onOrderInput(value: string) {
  this.orderQuery.set(value);
  this.orderOpen.set(true);
  if (!value.trim()) void this.onOrderChange('');
}

selectOrder(id: string) {
  const o = this.orders().find((x) => x.id === id);
  this.orderQuery.set(
    o ? `${o.no_order} — ${o.styles?.kode ?? ''} ${o.styles?.nama ?? ''}`.trim() : '',
  );
  this.orderOpen.set(false);
  this.detailView.set(true);
  void this.onOrderChange(id);
}

clearOrder() {
  this.orderQuery.set('');
  this.orderOpen.set(true);
  this.detailView.set(false);
  void this.onOrderChange('');
}

exitDetail() {
  this.detailView.set(false);
  if (this.tab() === 'order') {
    this.orderQuery.set('');
    void this.onOrderChange('');
  } else {
    this.lotNo.set('');
  }
}

closeOrderSoon() {
  // Tutup setelah klik opsi sempat jalan (blur terjadi sebelum click).
  setTimeout(() => this.orderOpen.set(false), 150);
}

  async onOrderChange(orderId: string) {
    this.selectedOrderId.set(orderId);
    if (!orderId) return;
    this.loadingDetail.set(true);
    const [movesRes, cutRes, prodRes, qcRes, shipRes, invRes] = await Promise.all([
      supabase
        .from('stock_movements')
        .select('*, materials(kode, nama, satuan)')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
      supabase
        .from('cutting_batches')
        .select('*, materials(kode, nama, satuan)')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
      supabase
        .from('production_batches')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
      supabase
        .from('qc_batches')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
      supabase
        .from('shipments')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
      supabase
        .from('invoices')
        .select('*')
        .eq('order_id', orderId)
        .order('created_at', { ascending: true }),
    ]);
    this.loadingDetail.set(false);
    const firstError =
      movesRes.error ?? cutRes.error ?? prodRes.error ?? qcRes.error ?? shipRes.error ?? invRes.error;
    if (firstError) {
      this.errorMsg.set('Gagal memuat jejak order: ' + firstError.message);
      return;
    }
    this.errorMsg.set('');
    this.movements.set((movesRes.data ?? []) as Movement[]);
    this.cuttingBatches.set((cutRes.data ?? []) as CuttingBatch[]);
    this.productionBatches.set((prodRes.data ?? []) as ProductionBatch[]);
    this.qcBatches.set((qcRes.data ?? []) as QcBatch[]);
    this.shipments.set((shipRes.data ?? []) as ShipmentRow[]);
    this.invoices.set((invRes.data ?? []) as InvoiceRow[]);
  }

  orderLabel(orderId: string | null): string {
    if (!orderId) return '-';
    const o = this.lotOrders().find((x) => x.id === orderId);
    return o ? `${o.no_order} — ${o.styles?.kode ?? ''}` : '-';
  }

  sjNumber(s: ShipmentRow): string {
    return s.no_sj ?? s.ref_dokumen ?? '-';
  }

  rincianText(s: ShipmentRow): string {
    if (!s.rincian || s.rincian.length === 0) return '-';
    return s.rincian.map((r) => `${r.size}: ${r.qty}`).join(', ');
  }

  formatNum(n: number | null | undefined): string {
    if (n === null || n === undefined) return '-';
    return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 4 });
  }

  formatMoney(n: number | null | undefined, currency: string | null | undefined): string {
    if (n === null || n === undefined) return '-';
    const prefix = currency === 'USD' ? '$ ' : 'Rp ';
    return (
      prefix +
      Number(n).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
  }

  formatMoneyPrint(n: number | null | undefined, currency: string | null | undefined): string {
    if (n === null || n === undefined) return '-';
    if (currency === 'USD') return this.formatMoney(n, currency);
    return 'Rp ' + Math.round(Number(n)).toLocaleString('id-ID');
  }

  formatDate(d: string | null | undefined): string {
    if (!d) return '-';
    return new Date(d + 'T00:00:00').toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  printReport() {
    window.print();
  }
}