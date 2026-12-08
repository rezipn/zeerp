import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';
import { ProfileService } from '../profile.service';

interface OrderRef {
  id: string;
  no_order: string;
  qty_order: number;
  harga_pcs: number | null;
  mata_uang: string;
  status: string;
  styles: { kode: string; nama: string } | null;
  buyers: { nama: string } | null;
}

interface SizeRow {
  size: string;
  qty: number;
}

interface ShipmentRef {
  id: string;
  tanggal: string;
  order_id: string;
  qty_kirim: number;
  no_sj: string | null;
  ref_dokumen: string | null;
  rincian: SizeRow[] | null;
  warna: string | null;
  orders: OrderRef | null;
}

interface InvoiceRow {
  id: string;
  no_invoice: string;
  tanggal: string;
  shipment_id: string;
  order_id: string;
  qty: number;
  harga_pcs: number;
  mata_uang: string;
  subtotal: number;
  ppn_persen: number;
  ppn_nominal: number;
  pph22_persen: number;
  pph22_nominal: number;
  pph23_persen: number;
  pph23_nominal: number;
  pph42_persen: number;
  pph42_nominal: number;
  total: number;
  catatan: string | null;
  created_at: string;
  shipments: ShipmentRef | null;
  orders: OrderRef | null;
}

interface PoSettings {
  id: number;
  nama_perusahaan: string;
  alamat: string | null;
  telepon: string | null;
  logo: string | null;
  ttd1_jabatan: string;
  ttd1_nama: string | null;
  ttd1_gambar: string | null;
  ttd2_jabatan: string;
  ttd2_nama: string | null;
  ttd2_gambar: string | null;
}

@Component({
  imports: [Loader],
  selector: 'app-invoices',
  styleUrl: './invoices.scss',
  templateUrl: './invoices.html',
})
export class Invoices implements OnInit {
  profile = inject(ProfileService);
  invoices = signal<InvoiceRow[]>([]);
  shipments = signal<ShipmentRef[]>([]);
  orders = signal<OrderRef[]>([]);
  settings = signal<PoSettings | null>(null);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar invoice
q = signal('');
fOrderFilter = signal('');
fTglDari = signal('');
fTglSampai = signal('');

filteredInvoices = computed(() => {
  const k = this.q().trim().toLowerCase();
  const o = this.fOrderFilter();
  const dari = this.fTglDari();
  const sampai = this.fTglSampai();
  return this.invoices().filter((inv) => {
    if (o && inv.order_id !== o) return false;
    const tgl = (inv.tanggal ?? '').slice(0, 10);
    if (dari && tgl < dari) return false;
    if (sampai && tgl > sampai) return false;
    if (!k) return true;
    const teks =
      `${inv.no_invoice} ${inv.orders?.no_order ?? ''} ${this.sjNumber(inv.shipments)} ${inv.shipments?.warna ?? ''}`.toLowerCase();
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
  invoiceToDelete = signal<InvoiceRow | null>(null);
  deleting = signal(false);
  printInvoice = signal<InvoiceRow | null>(null);

  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fNoInvoice = signal('');
  fShipmentId = signal('');
  fCatatan = signal('');
  fPpn = signal(true);
  fPpnPersen = signal('11');
  fPph22 = signal(false);
  fPph22Persen = signal('1,5');
  fPph23 = signal(false);
  fPph23Persen = signal('2');
  fPph42 = signal(false);
  fPph42Persen = signal('10');

  invoicedShipmentIds = computed(() => new Set(this.invoices().map((i) => i.shipment_id)));

  availableShipments = computed(() =>
    this.shipments().filter(
      (s) => !this.invoicedShipmentIds().has(s.id) || s.id === this.editingShipmentId(),
    ),
  );

  editingShipmentId = computed(
    () => this.invoices().find((i) => i.id === this.editingId())?.shipment_id ?? null,
  );

  selectedShipment = computed(
    () => this.shipments().find((s) => s.id === this.fShipmentId()) ?? null,
  );

  editingInvoice = computed(() => this.invoices().find((i) => i.id === this.editingId()) ?? null);

  subtotal = computed(() => {
    const s = this.selectedShipment();
    if (!s) return 0;
    return Number(s.qty_kirim) * Number(s.orders?.harga_pcs ?? 0);
  });

  ppnNominal = computed(() =>
    this.fPpn() ? (this.subtotal() * (this.parseNum(this.fPpnPersen()) ?? 0)) / 100 : 0,
  );

  pph22Nominal = computed(() =>
    this.fPph22() ? (this.subtotal() * (this.parseNum(this.fPph22Persen()) ?? 0)) / 100 : 0,
  );

  pph23Nominal = computed(() =>
    this.fPph23() ? (this.subtotal() * (this.parseNum(this.fPph23Persen()) ?? 0)) / 100 : 0,
  );

  pph42Nominal = computed(() =>
    this.fPph42() ? (this.subtotal() * (this.parseNum(this.fPph42Persen()) ?? 0)) / 100 : 0,
  );

  totalTagihan = computed(
    () =>
      this.subtotal() +
      this.ppnNominal() -
      this.pph22Nominal() -
      this.pph23Nominal() -
      this.pph42Nominal(),
  );

  summaryRows = computed(() =>
    this.orders()
      .filter((o) => o.harga_pcs !== null && o.harga_pcs !== undefined)
      .map((o) => {
        const harga = Number(o.harga_pcs);
        const terkirimPcs = this.shipments()
          .filter((s) => s.order_id === o.id)
          .reduce((sum, s) => sum + Number(s.qty_kirim), 0);
        const terinvoice = this.invoices()
          .filter((i) => i.order_id === o.id)
          .reduce((sum, i) => sum + Number(i.subtotal), 0);
        const nilaiTerkirim = terkirimPcs * harga;
        return {
          ...o,
          nilaiOrder: Number(o.qty_order) * harga,
          terkirimPcs,
          nilaiTerkirim,
          terinvoice,
          sisaTagihan: nilaiTerkirim - terinvoice,
        };
      }),
  );

  async ngOnInit() {
    window.addEventListener('afterprint', () => this.printInvoice.set(null));
    await this.loadData();
    this.loading.set(false);
  }

  async loadData() {
    const [invoicesRes, shipmentsRes, ordersRes, settingsRes] = await Promise.all([
      supabase
        .from('invoices')
        .select(
          '*, shipments(tanggal, qty_kirim, no_sj, ref_dokumen, rincian, warna), orders(no_order, qty_order, harga_pcs, mata_uang, status, styles(kode, nama), buyers(nama))',
        )
        .order('created_at', { ascending: false }),
      supabase
        .from('shipments')
        .select(
          'id, tanggal, order_id, qty_kirim, no_sj, ref_dokumen, rincian, warna, orders(no_order, qty_order, harga_pcs, mata_uang, status, styles(kode, nama), buyers(nama))',
        )
        .order('created_at', { ascending: false }),
      supabase
        .from('orders')
        .select('id, no_order, qty_order, harga_pcs, mata_uang, status, styles(kode, nama), buyers(nama)')
        .order('created_at', { ascending: false }),
      supabase.from('po_settings').select('*').eq('id', 1).single(),
    ]);

    if (invoicesRes.error || shipmentsRes.error || ordersRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' +
          (invoicesRes.error?.message ?? shipmentsRes.error?.message ?? ordersRes.error?.message),
      );
      return;
    }

    this.invoices.set((invoicesRes.data ?? []) as InvoiceRow[]);
    this.shipments.set((shipmentsRes.data ?? []) as unknown as ShipmentRef[]);
    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    if (!settingsRes.error) this.settings.set(settingsRes.data as PoSettings);
  }

  nextInvoiceNumber(): string {
    const d = this.fTanggal().replace(/-/g, '');
    const count = this.invoices().filter((i) => i.tanggal === this.fTanggal()).length;
    return `INV-${d}-${String(count + 1).padStart(3, '0')}`;
  }

  onTanggalChange(value: string) {
    this.fTanggal.set(value);
    if (!this.editingId()) this.fNoInvoice.set(this.nextInvoiceNumber());
  }

  toggleForm() {
    if (this.detailView()) {
      this.exitDetail();
    } else {
      this.enterDetail();
    }
  }

  enterDetail() {
    if (!this.fNoInvoice()) this.fNoInvoice.set(this.nextInvoiceNumber());
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  exitDetail() {
    this.detailView.set(false);
    this.showForm.set(false);
    this.editingId.set(null);
    this.resetForm();
  }

  startEdit(inv: InvoiceRow) {
    this.editingId.set(inv.id);
    this.fTanggal.set(inv.tanggal);
    this.fNoInvoice.set(inv.no_invoice);
    this.fShipmentId.set(inv.shipment_id);
    this.fCatatan.set(inv.catatan ?? '');
    this.fPpn.set(Number(inv.ppn_persen) > 0);
    this.fPpnPersen.set(Number(inv.ppn_persen) > 0 ? this.formatNum(Number(inv.ppn_persen)) : '11');
    this.fPph22.set(Number(inv.pph22_persen) > 0);
    this.fPph22Persen.set(Number(inv.pph22_persen) > 0 ? this.formatNum(Number(inv.pph22_persen)) : '1,5');
    this.fPph23.set(Number(inv.pph23_persen) > 0);
    this.fPph23Persen.set(Number(inv.pph23_persen) > 0 ? this.formatNum(Number(inv.pph23_persen)) : '2');
    this.fPph42.set(Number(inv.pph42_persen) > 0);
    this.fPph42Persen.set(Number(inv.pph42_persen) > 0 ? this.formatNum(Number(inv.pph42_persen)) : '10');
    this.detailView.set(true);
    this.showForm.set(true);
    requestAnimationFrame(() => this.animateFormIn());
  }

  cancelEdit() {
    this.exitDetail();
  }

  resetForm() {
    this.fTanggal.set(new Date().toLocaleDateString('en-CA'));
    this.fNoInvoice.set('');
    this.fShipmentId.set('');
    this.fCatatan.set('');
    this.fPpn.set(true);
    this.fPpnPersen.set('11');
    this.fPph22.set(false);
    this.fPph22Persen.set('1,5');
    this.fPph23.set(false);
    this.fPph23Persen.set('2');
    this.fPph42.set(false);
    this.fPph42Persen.set('10');
  }

  askDelete(inv: InvoiceRow) {
    this.invoiceToDelete.set(inv);
  }

  cancelDelete() {
    this.invoiceToDelete.set(null);
  }

  async confirmDelete() {
    const inv = this.invoiceToDelete();
    if (!inv) return;
    this.deleting.set(true);
    const { error } = await supabase.from('invoices').delete().eq('id', inv.id);
    this.deleting.set(false);
    this.invoiceToDelete.set(null);
    if (error) {
      this.errorMsg.set('Gagal menghapus invoice: ' + error.message);
      return;
    }
    if (this.editingId() === inv.id) this.cancelEdit();
    this.errorMsg.set('');
    await this.loadData();
  }

  sjNumber(s: ShipmentRef | null): string {
    if (!s) return '-';
    return s.no_sj ?? s.ref_dokumen ?? '-';
  }

  printInv(inv: InvoiceRow) {
    this.printInvoice.set(inv);
    setTimeout(() => window.print(), 150);
  }

  printRows(inv: InvoiceRow): SizeRow[] {
    const r = inv.shipments?.rincian;
    if (r && r.length > 0) return r;
    return [{ size: '-', qty: Number(inv.qty) }];
  }

  animateFormIn() {
    if (!document.querySelector('.invoice-form-panel')) return;
    animate('.invoice-form-panel', {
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

  formatMoney(n: number, currency: string): string {
    const num = n.toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return currency === 'USD' ? '$ ' + num : 'Rp ' + num;
  }

  formatMoneyPrint(n: number, currency: string): string {
    if (currency === 'USD') return this.formatMoney(n, currency);
    return 'Rp ' + Math.round(n).toLocaleString('id-ID');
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

  async saveInvoice() {
    const shipment = this.selectedShipment();
    if (!shipment) return;
    const order = shipment.orders;
    if (!order || order.harga_pcs === null || order.harga_pcs === undefined) {
      this.errorMsg.set('Order ini belum punya harga per pcs. Isi dulu di menu Order & Style.');
      return;
    }

    this.saving.set(true);
    const editingId = this.editingId();

    const payload = {
      no_invoice: this.fNoInvoice().trim() || this.nextInvoiceNumber(),
      tanggal: this.fTanggal(),
      shipment_id: shipment.id,
      order_id: shipment.order_id,
      qty: Number(shipment.qty_kirim),
      harga_pcs: Number(order.harga_pcs),
      mata_uang: order.mata_uang ?? 'IDR',
      subtotal: this.subtotal(),
      ppn_persen: this.fPpn() ? (this.parseNum(this.fPpnPersen()) ?? 11) : 0,
      ppn_nominal: this.ppnNominal(),
      pph22_persen: this.fPph22() ? (this.parseNum(this.fPph22Persen()) ?? 0) : 0,
      pph22_nominal: this.pph22Nominal(),
      pph23_persen: this.fPph23() ? (this.parseNum(this.fPph23Persen()) ?? 0) : 0,
      pph23_nominal: this.pph23Nominal(),
      pph42_persen: this.fPph42() ? (this.parseNum(this.fPph42Persen()) ?? 0) : 0,
      pph42_nominal: this.pph42Nominal(),
      total: this.totalTagihan(),
      catatan: this.fCatatan().trim() || null,
    };

    const { error } = editingId
      ? await supabase.from('invoices').update(payload).eq('id', editingId)
      : await supabase.from('invoices').insert(payload);

    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menyimpan invoice: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.editingId.set(null);
    this.resetForm();
    await this.loadData();

    animate('.invoice-form-panel', {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(() => {
      this.exitDetail();
      if (!editingId) requestAnimationFrame(() => this.animateNewRow());
    }, 220);
  }
}