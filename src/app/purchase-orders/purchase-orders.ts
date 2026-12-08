import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';
import { animate } from 'animejs';

interface Supplier {
  id: string;
  nama: string;
  kontak: string | null;
  alamat: string | null;
}

interface MaterialRef {
  id: string;
  kode: string;
  nama: string;
  satuan: string;
}

interface PoRow {
  id: string;
  no_po: string;
  tanggal: string;
  supplier_id: string | null;
  mata_uang: string;
  ppn: boolean;
  ppn_persen: number;
  subtotal: number;
  pajak: number;
  total: number;
  catatan: string | null;
  created_at: string;
  suppliers: Supplier | null;
  pph22: boolean;
  pph22_persen: number;
  pph22_nominal: number;
  pph23: boolean;
  pph23_persen: number;
  pph23_nominal: number;
  pph42: boolean;
  pph42_persen: number;
  pph42_nominal: number;
  bea_masuk: boolean;
  bea_masuk_persen: number;
  bea_masuk_nominal: number;
}

interface PoItemRow {
  id: string;
  po_id: string;
  material_id: string | null;
  kode: string | null;
  nama: string;
  deskripsi: string | null;
  qty: number;
  satuan: string | null;
  harga_satuan: number;
  jumlah: number;
  remarks: string | null;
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

interface ItemDraft {
  materialId: string;
  kode: string;
  nama: string;
  deskripsi: string;
  qty: string;
  satuan: string;
  harga: string;
  remarks: string;
}

@Component({
  imports: [Loader],
  selector: 'app-purchase-orders',
  styleUrl: './purchase-orders.scss',
  templateUrl: './purchase-orders.html',
})
export class PurchaseOrders implements OnInit {
  profile = inject(ProfileService);

  pos = signal<PoRow[]>([]);
  suppliers = signal<Supplier[]>([]);
  materials = signal<MaterialRef[]>([]);
  settings = signal<PoSettings | null>(null);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar PO
q = signal('');
fMataUangFilter = signal('');
tglDari = signal('');
tglSampai = signal('');

filteredPos = computed(() => {
  const k = this.q().trim().toLowerCase();
  const mu = this.fMataUangFilter();
  const dari = this.tglDari();
  const sampai = this.tglSampai();
  return this.pos().filter((p) => {
    const teks = `${p.no_po} ${p.suppliers?.nama ?? ''} ${p.mata_uang}`.toLowerCase();
    if (k && !teks.includes(k)) return false;
    if (mu && p.mata_uang !== mu) return false;
    if (dari && p.tanggal < dari) return false;
    if (sampai && p.tanggal > sampai) return false;
    return true;
  });
});

resetFilter() {
  this.q.set('');
  this.fMataUangFilter.set('');
  this.tglDari.set('');
  this.tglSampai.set('');
}

  // Form PO baru
  showForm = signal(false);
  editingId = signal<string | null>(null);
  editingNoPo = signal('');
  saving = signal(false);
  fTanggal = signal(new Date().toLocaleDateString('en-CA'));
  fSupplierId = signal('');
  fSupplierBaru = signal('');
  fMataUang = signal('IDR');
  fPpn = signal(true);
  fPpnPersen = signal('11');
  fPph22 = signal(false);
  fPph22Persen = signal('2,5');
  fPph23 = signal(false);
  fPph23Persen = signal('2');
  fPph42 = signal(false);
  fPph42Persen = signal('10');
  fBeaMasuk = signal(false);
  fBeaMasukPersen = signal('0');
  fCatatan = signal('');
  items = signal<ItemDraft[]>([]);
  pickMaterialId = signal('');

  // Ikon info pajak yang sedang terbuka
  infoOpen = signal('');

  // Cetak
  printPo = signal<PoRow | null>(null);
  printItems = signal<PoItemRow[]>([]);
  // Hapus PO
poToDelete = signal<PoRow | null>(null);
deleting = signal(false);

  // Pengaturan perusahaan & tanda tangan
  showSettings = signal(false);
  savingSettings = signal(false);
  sNamaPerusahaan = signal('');
  sAlamat = signal('');
  sTelepon = signal('');
  sLogo = signal('');
  sTtd1Jabatan = signal('');
  sTtd1Nama = signal('');
  sTtd1Gambar = signal('');
  sTtd2Jabatan = signal('');
  sTtd2Nama = signal('');
  sTtd2Gambar = signal('');

  subtotal = computed(() =>
    this.items().reduce((sum, it) => sum + this.itemJumlah(it), 0)
  );

  pajak = computed(() => {
    if (!this.fPpn()) return 0;
    const persen = this.parseNum(this.fPpnPersen()) ?? 0;
    return (this.subtotal() * persen) / 100;
  });

  pph22Nominal = computed(() => {
    if (!this.fPph22()) return 0;
    const persen = this.parseNum(this.fPph22Persen()) ?? 0;
    return (this.subtotal() * persen) / 100;
  });

  pph23Nominal = computed(() => {
    if (!this.fPph23()) return 0;
    const persen = this.parseNum(this.fPph23Persen()) ?? 0;
    return (this.subtotal() * persen) / 100;
  });

  pph42Nominal = computed(() => {
    if (!this.fPph42()) return 0;
    const persen = this.parseNum(this.fPph42Persen()) ?? 0;
    return (this.subtotal() * persen) / 100;
  });

  beaMasukNominal = computed(() => {
    if (!this.fBeaMasuk()) return 0;
    const persen = this.parseNum(this.fBeaMasukPersen()) ?? 0;
    return (this.subtotal() * persen) / 100;
  });

  total = computed(
    () =>
      this.subtotal() +
      this.pajak() +
      this.pph22Nominal() +
      this.beaMasukNominal() -
      this.pph23Nominal() -
      this.pph42Nominal()
  );

  toggleInfo(key: string) {
    this.infoOpen.update((v) => (v === key ? '' : key));
  }

  async ngOnInit() {
    const [posRes, suppliersRes, materialsRes, settingsRes] = await Promise.all([
      supabase
        .from('purchase_orders')
        .select('*, suppliers(nama, kontak, alamat)')
        .order('created_at', { ascending: false }),
      supabase.from('suppliers').select('id, nama, kontak, alamat').order('nama'),
      supabase.from('materials').select('id, kode, nama, satuan').order('kode'),
      supabase.from('po_settings').select('*').eq('id', 1).single(),
    ]);

    if (posRes.error || suppliersRes.error || materialsRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' +
          (posRes.error?.message ?? suppliersRes.error?.message ?? materialsRes.error?.message)
      );
      this.loading.set(false);
      return;
    }

    this.pos.set((posRes.data ?? []) as PoRow[]);
    this.suppliers.set((suppliersRes.data ?? []) as Supplier[]);
    this.materials.set(materialsRes.data ?? []);
    if (!settingsRes.error && settingsRes.data) {
      this.settings.set(settingsRes.data as PoSettings);
      this.fillSettingsForm(settingsRes.data as PoSettings);
    }
    this.loading.set(false);
  }

  toggleForm() {
    const open = !this.showForm();
    this.showForm.set(open);
    if (open && this.items().length === 0) {
      this.items.set([this.blankItem()]);
    }
    if (open) {
      requestAnimationFrame(() => this.animatePanel('.po-form-panel'));
    }
  }

  resetForm() {
    this.editingId.set(null);
    this.editingNoPo.set('');
    this.fSupplierId.set('');
    this.fSupplierBaru.set('');
    this.fMataUang.set('IDR');
    this.fPpn.set(true);
    this.fPpnPersen.set('11');
    this.fPph22.set(false);
    this.fPph22Persen.set('2,5');
    this.fPph23.set(false);
    this.fPph23Persen.set('2');
    this.fPph42.set(false);
    this.fPph42Persen.set('10');
    this.fBeaMasuk.set(false);
    this.fBeaMasukPersen.set('0');
    this.fCatatan.set('');
    this.items.set([]);
    this.showForm.set(false);
  }

  async loadPoIntoForm(po: PoRow, mode: 'edit' | 'copy') {
    const { data, error } = await supabase
      .from('po_items')
      .select('*')
      .eq('po_id', po.id)
      .order('created_at');
    if (error) {
      this.errorMsg.set('Gagal memuat item PO: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.editingId.set(mode === 'edit' ? po.id : null);
    this.editingNoPo.set(mode === 'edit' ? po.no_po : '');
    this.fTanggal.set(mode === 'edit' ? po.tanggal : new Date().toLocaleDateString('en-CA'));
    this.fSupplierId.set(po.supplier_id ?? '');
    this.fSupplierBaru.set('');
    this.fMataUang.set(po.mata_uang);
    this.fPpn.set(po.ppn);
    this.fPpnPersen.set(po.ppn_persen > 0 ? this.formatNum(po.ppn_persen) : '11');
    this.fPph22.set(po.pph22);
    this.fPph22Persen.set(po.pph22_persen > 0 ? this.formatNum(po.pph22_persen) : '2,5');
    this.fPph23.set(po.pph23);
    this.fPph23Persen.set(po.pph23_persen > 0 ? this.formatNum(po.pph23_persen) : '2');
    this.fPph42.set(po.pph42);
    this.fPph42Persen.set(po.pph42_persen > 0 ? this.formatNum(po.pph42_persen) : '10');
    this.fBeaMasuk.set(po.bea_masuk);
    this.fBeaMasukPersen.set(po.bea_masuk_persen > 0 ? this.formatNum(po.bea_masuk_persen) : '0');
    this.fCatatan.set(po.catatan ?? '');
    const rows = (data ?? []) as PoItemRow[];
    this.items.set(
      rows.length
        ? rows.map((r) => ({
            materialId: r.material_id ?? '',
            kode: r.kode ?? '',
            nama: r.nama,
            deskripsi: r.deskripsi ?? '',
            qty: this.formatNum(r.qty),
            satuan: r.satuan ?? '',
            harga: this.formatNum(r.harga_satuan),
            remarks: r.remarks ?? '',
          }))
        : [this.blankItem()]
    );
    this.showForm.set(true);
    requestAnimationFrame(() => this.animatePanel('.po-form-panel'));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  editPo(po: PoRow) {
    this.loadPoIntoForm(po, 'edit');
  }

  copyPo(po: PoRow) {
    this.loadPoIntoForm(po, 'copy');
  }

  cancelEdit() {
    this.resetForm();
  }

  askDeletePo(po: PoRow) {
  this.poToDelete.set(po);
}

cancelDeletePo() {
  this.poToDelete.set(null);
}

async confirmDeletePo() {
  const po = this.poToDelete();
  if (!po || this.deleting()) return;
  this.deleting.set(true);
  const { error } = await supabase.from('purchase_orders').delete().eq('id', po.id);
  this.deleting.set(false);
  if (error) {
    this.errorMsg.set('Gagal menghapus PO: ' + error.message);
    return;
  }
  this.poToDelete.set(null);
  this.pos.update((list) => list.filter((p) => p.id !== po.id));
  if (this.editingId() === po.id) this.cancelEdit();
}

  toggleSettings() {
    const open = !this.showSettings();
    this.showSettings.set(open);
    if (open) {
      requestAnimationFrame(() => this.animatePanel('.po-settings-panel'));
    }
  }

  animatePanel(selector: string) {
    if (!document.querySelector(selector)) return;
    animate(selector, {
      opacity: [0, 1],
      y: [-12, 0],
      duration: 380,
      ease: 'outQuad',
    });
  }

  blankItem(): ItemDraft {
    return {
      materialId: '',
      kode: '',
      nama: '',
      deskripsi: '',
      qty: '',
      satuan: '',
      harga: '',
      remarks: '',
    };
  }

  addItemFromMaterial() {
    const m = this.materials().find((x) => x.id === this.pickMaterialId());
    if (!m) return;
    const newItem = { ...this.blankItem(), materialId: m.id, kode: m.kode, nama: m.nama, satuan: m.satuan };
    this.items.update((list) => {
      const blankIdx = list.findIndex((it) => !it.nama.trim() && !it.kode.trim());
      if (blankIdx >= 0) {
        return list.map((it, i) => (i === blankIdx ? newItem : it));
      }
      return [...list, newItem];
    });
    this.pickMaterialId.set('');
  }

  addManualItem() {
    this.items.update((list) => [...list, this.blankItem()]);
  }

  removeItem(index: number) {
    this.items.update((list) => list.filter((_, i) => i !== index));
  }

  updateItem(index: number, field: keyof ItemDraft, value: string) {
    this.items.update((list) =>
      list.map((it, i) => (i === index ? { ...it, [field]: value } : it))
    );
  }

  itemJumlah(it: ItemDraft): number {
    const qty = this.parseNum(it.qty) ?? 0;
    const harga = this.parseNum(it.harga) ?? 0;
    return qty * harga;
  }

  async savePo() {
    const validItems = this.items().filter(
      (it) => it.nama.trim() && (this.parseNum(it.qty) ?? 0) > 0
    );
    if (validItems.length === 0) {
      this.errorMsg.set('Isi minimal satu item dengan nama dan qty lebih dari 0.');
      return;
    }
    this.saving.set(true);
    this.errorMsg.set('');

    let supplierId = this.fSupplierId() || null;
    const supplierBaru = this.fSupplierBaru().trim();
    if (supplierBaru) {
      const { data: sup, error: supErr } = await supabase
        .from('suppliers')
        .insert({ nama: supplierBaru })
        .select('id, nama, kontak, alamat')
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

    // Mode edit: update PO yang sama, nomor PO tidak berubah
    const editId = this.editingId();
    if (editId) {
      const { data, error } = await supabase
        .from('purchase_orders')
        .update({
          tanggal: this.fTanggal(),
          supplier_id: supplierId,
          mata_uang: this.fMataUang(),
          ppn: this.fPpn(),
          ppn_persen: this.fPpn() ? this.parseNum(this.fPpnPersen()) ?? 11 : 0,
          subtotal: this.subtotal(),
          pajak: this.pajak(),
          total: this.total(),
          catatan: this.fCatatan().trim() || null,
          pph22: this.fPph22(),
          pph22_persen: this.fPph22() ? this.parseNum(this.fPph22Persen()) ?? 2.5 : 0,
          pph22_nominal: this.pph22Nominal(),
          pph23: this.fPph23(),
          pph23_persen: this.fPph23() ? this.parseNum(this.fPph23Persen()) ?? 2 : 0,
          pph23_nominal: this.pph23Nominal(),
          pph42: this.fPph42(),
          pph42_persen: this.fPph42() ? this.parseNum(this.fPph42Persen()) ?? 10 : 0,
          pph42_nominal: this.pph42Nominal(),
          bea_masuk: this.fBeaMasuk(),
          bea_masuk_persen: this.fBeaMasuk() ? this.parseNum(this.fBeaMasukPersen()) ?? 0 : 0,
          bea_masuk_nominal: this.beaMasukNominal(),
        })
        .eq('id', editId)
        .select('*, suppliers(nama, kontak, alamat)')
        .single();
      if (error) {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan perubahan PO: ' + error.message);
        return;
      }
      const updated = data as PoRow;
      const { error: delErr } = await supabase.from('po_items').delete().eq('po_id', editId);
      if (delErr) {
        this.saving.set(false);
        this.errorMsg.set('PO terupdate, tapi item lama gagal dihapus: ' + delErr.message);
        return;
      }
      const rows = validItems.map((it) => ({
        po_id: editId,
        material_id: it.materialId || null,
        kode: it.kode.trim() || null,
        nama: it.nama.trim(),
        deskripsi: it.deskripsi.trim() || null,
        qty: this.parseNum(it.qty) ?? 0,
        satuan: it.satuan.trim() || null,
        harga_satuan: this.parseNum(it.harga) ?? 0,
        jumlah: this.itemJumlah(it),
        remarks: it.remarks.trim() || null,
      }));
      const { error: itemErr } = await supabase.from('po_items').insert(rows);
      this.saving.set(false);
      this.pos.update((list) => list.map((p) => (p.id === editId ? updated : p)));
      if (itemErr) {
        this.errorMsg.set('PO terupdate, tapi item gagal disimpan: ' + itemErr.message);
        return;
      }
      this.resetForm();
      return;
    }

    // Nomor PO otomatis: PO-YYYYMMDD-001
    const prefix = 'PO-' + this.fTanggal().replaceAll('-', '') + '-';
    const { count } = await supabase
      .from('purchase_orders')
      .select('id', { count: 'exact', head: true })
      .like('no_po', prefix + '%');
    let seq = (count ?? 0) + 1;

    let po: PoRow | null = null;
    for (let attempt = 0; attempt < 3 && !po; attempt++) {
      const noPo = prefix + String(seq).padStart(3, '0');
      const { data, error } = await supabase
        .from('purchase_orders')
        .insert({
          no_po: noPo,
          tanggal: this.fTanggal(),
          supplier_id: supplierId,
          mata_uang: this.fMataUang(),
          ppn: this.fPpn(),
          ppn_persen: this.fPpn() ? this.parseNum(this.fPpnPersen()) ?? 11 : 0,
          subtotal: this.subtotal(),
          pajak: this.pajak(),
          total: this.total(),
          catatan: this.fCatatan().trim() || null,
          pph22: this.fPph22(),
          pph22_persen: this.fPph22() ? this.parseNum(this.fPph22Persen()) ?? 2.5 : 0,
          pph22_nominal: this.pph22Nominal(),
          pph23: this.fPph23(),
          pph23_persen: this.fPph23() ? this.parseNum(this.fPph23Persen()) ?? 2 : 0,
          pph23_nominal: this.pph23Nominal(),
          pph42: this.fPph42(),
          pph42_persen: this.fPph42() ? this.parseNum(this.fPph42Persen()) ?? 10 : 0,
          pph42_nominal: this.pph42Nominal(),
          bea_masuk: this.fBeaMasuk(),
          bea_masuk_persen: this.fBeaMasuk() ? this.parseNum(this.fBeaMasukPersen()) ?? 0 : 0,
          bea_masuk_nominal: this.beaMasukNominal(),
        })
        .select('*, suppliers(nama, kontak, alamat)')
        .single();
      if (!error) {
        po = data as PoRow;
      } else if (error.code === '23505') {
        seq++;
      } else {
        this.saving.set(false);
        this.errorMsg.set('Gagal menyimpan PO: ' + error.message);
        return;
      }
    }

    if (!po) {
      this.saving.set(false);
      this.errorMsg.set('Gagal membuat nomor PO. Coba simpan lagi.');
      return;
    }

    const rows = validItems.map((it) => ({
      po_id: po!.id,
      material_id: it.materialId || null,
      kode: it.kode.trim() || null,
      nama: it.nama.trim(),
      deskripsi: it.deskripsi.trim() || null,
      qty: this.parseNum(it.qty) ?? 0,
      satuan: it.satuan.trim() || null,
      harga_satuan: this.parseNum(it.harga) ?? 0,
      jumlah: this.itemJumlah(it),
      remarks: it.remarks.trim() || null,
    }));

    const { error: itemErr } = await supabase.from('po_items').insert(rows);
    this.saving.set(false);
    this.pos.update((list) => [po!, ...list]);

    if (itemErr) {
      this.errorMsg.set('PO tersimpan, tapi item gagal: ' + itemErr.message);
      return;
    }

    this.resetForm();
  }

  async openPrint(po: PoRow) {
    const { data, error } = await supabase
      .from('po_items')
      .select('*')
      .eq('po_id', po.id)
      .order('created_at');
    if (error) {
      this.errorMsg.set('Gagal memuat item PO: ' + error.message);
      return;
    }
    this.printItems.set((data ?? []) as PoItemRow[]);
    this.printPo.set(po);
    setTimeout(() => window.print(), 150);
  }

  fillSettingsForm(s: PoSettings) {
    this.sNamaPerusahaan.set(s.nama_perusahaan ?? '');
    this.sAlamat.set(s.alamat ?? '');
    this.sTelepon.set(s.telepon ?? '');
    this.sLogo.set(s.logo ?? '');
    this.sTtd1Jabatan.set(s.ttd1_jabatan ?? '');
    this.sTtd1Nama.set(s.ttd1_nama ?? '');
    this.sTtd1Gambar.set(s.ttd1_gambar ?? '');
    this.sTtd2Jabatan.set(s.ttd2_jabatan ?? '');
    this.sTtd2Nama.set(s.ttd2_nama ?? '');
    this.sTtd2Gambar.set(s.ttd2_gambar ?? '');
  }

  onFileSelected(event: Event, target: 'logo' | 'ttd1' | 'ttd2') {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = target === 'logo' ? 600 : 500;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        if (target === 'logo') this.sLogo.set(dataUrl);
        if (target === 'ttd1') this.sTtd1Gambar.set(dataUrl);
        if (target === 'ttd2') this.sTtd2Gambar.set(dataUrl);
      };
      img.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  }

  async saveSettings() {
    this.savingSettings.set(true);
    const payload = {
      id: 1,
      nama_perusahaan: this.sNamaPerusahaan().trim() || 'PT JUMPWIN SPORTS INDONESIA',
      alamat: this.sAlamat().trim() || null,
      telepon: this.sTelepon().trim() || null,
      logo: this.sLogo() || null,
      ttd1_jabatan: this.sTtd1Jabatan().trim() || 'Merchandiser-Purchaser',
      ttd1_nama: this.sTtd1Nama().trim() || null,
      ttd1_gambar: this.sTtd1Gambar() || null,
      ttd2_jabatan: this.sTtd2Jabatan().trim() || 'President Director',
      ttd2_nama: this.sTtd2Nama().trim() || null,
      ttd2_gambar: this.sTtd2Gambar() || null,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('po_settings')
      .upsert(payload)
      .select('*')
      .single();
    this.savingSettings.set(false);
    if (error) {
      this.errorMsg.set('Gagal menyimpan pengaturan: ' + error.message);
      return;
    }
    this.settings.set(data as PoSettings);
    this.errorMsg.set('');
    this.showSettings.set(false);
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return n.toLocaleString('id-ID', { maximumFractionDigits: 4 });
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
}