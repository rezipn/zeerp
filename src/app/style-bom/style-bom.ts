import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';
import { animate } from 'animejs';

interface Style {
  id: string;
  kode: string;
  nama: string;
  kategori: string | null;
  ukuran: string | null;
  target_qty: number | null;
  aktif: boolean;
}

interface Material {
  id: string;
  kode: string;
  nama: string;
  jenis: string | null;
  warna: string | null;
  satuan: string;
  klasifikasi: string | null;
  supplier: string | null;
  stok_minimum: number;
  aktif: boolean;
}

interface BomItem {
  id: string;
  style_id: string;
  material_id: string;
  kebutuhan_per_pcs: number | null;
  materials: Material;
}

@Component({
  imports: [Loader],
  selector: 'app-style-bom',
  styleUrl: './style-bom.scss',
  templateUrl: './style-bom.html',
})
export class StyleBom implements OnInit {
  // Untuk gate tombol tulis: hanya admin, merchandiser, ppic (PPIC menulis
  // Order & Style; manager/viewer read-only). Sebelumnya tombol tulis tidak
  // di-gate dan ikut tersembunyi CSS readonly-mode untuk merchandiser.
  profile = inject(ProfileService);

  styles = signal<Style[]>([]);
  materials = signal<Material[]>([]);
  bomItems = signal<BomItem[]>([]);
  selectedStyleId = signal<string | null>(null);
  detailView = signal(false);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar barang jadi & bahan
qStyle = signal('');
qMat = signal('');
fJenisMat = signal('');
fStatusMat = signal('');

filteredStyles = computed(() => {
  const k = this.qStyle().trim().toLowerCase();
  if (!k) return this.styles();
  return this.styles().filter((s) =>
    `${s.kode} ${s.nama} ${s.kategori ?? ''}`.toLowerCase().includes(k));
});

jenisOptions = computed(() =>
  [...new Set(this.materials().map((m) => m.jenis).filter((j): j is string => !!j))].sort());

filteredMaterials = computed(() => {
  const k = this.qMat().trim().toLowerCase();
  const j = this.fJenisMat();
  const st = this.fStatusMat();
  return this.materials().filter((m) => {
    if (j && m.jenis !== j) return false;
    if (st === 'Aktif' && !m.aktif) return false;
    if (st === 'Nonaktif' && m.aktif) return false;
    if (!k) return true;
    const teks =
      `${m.kode} ${m.nama} ${m.jenis ?? ''} ${m.warna ?? ''} ${m.klasifikasi ?? ''} ${m.supplier ?? ''}`.toLowerCase();
    return teks.includes(k);
  });
});

resetStyleFilter() {
  this.qStyle.set('');
}

resetMatFilter() {
  this.qMat.set('');
  this.fJenisMat.set('');
  this.fStatusMat.set('');
}

  newMaterialId = signal('');
  newKebutuhan = signal('');
  saving = signal(false);

  showStyleForm = signal(false);
  savingStyle = signal(false);
  fStyleKode = signal('');
  fStyleNama = signal('');
  fStyleKategori = signal('');
  fStyleUkuran = signal('');
  fStyleTarget = signal('');

  showMaterialForm = signal(false);
  savingMaterial = signal(false);
  editingMaterialId = signal<string | null>(null);
  fMatKode = signal('');
  fMatNama = signal('');
  fMatJenis = signal('Kain');
  fMatWarna = signal('');
  fMatSatuan = signal('meter');
  fMatKlasifikasi = signal('Bahan Baku');
  fMatSupplier = signal('');

  selectedStyle = computed(
    () => this.styles().find((s) => s.id === this.selectedStyleId()) ?? null
  );

  selectedBom = computed(() =>
    this.bomItems()
      .filter((b) => b.style_id === this.selectedStyleId())
      .sort((a, b) => a.materials.kode.localeCompare(b.materials.kode))
  );

  availableMaterials = computed(() => {
    const used = new Set(this.selectedBom().map((b) => b.material_id));
    return this.materials().filter((m) => m.aktif && !used.has(m.id));
  });

  nextMaterialKode = computed(() => {
    const nums = this.materials()
      .map((m) => /^BHN-(\d+)$/.exec(m.kode)?.[1])
      .filter((n): n is string => !!n)
      .map(Number);
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return 'BHN-' + String(next).padStart(3, '0');
  });

  async ngOnInit() {
    const [stylesRes, materialsRes, bomRes] = await Promise.all([
      supabase.from('styles').select('*').order('kode'),
      supabase.from('materials').select('*').order('kode'),
      supabase.from('bom_items').select('*, materials(*)'),
    ]);

    if (stylesRes.error || materialsRes.error || bomRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' +
          (stylesRes.error?.message ?? materialsRes.error?.message ?? bomRes.error?.message)
      );
      this.loading.set(false);
      return;
    }

    this.styles.set(stylesRes.data ?? []);
    this.materials.set(materialsRes.data ?? []);
    this.bomItems.set((bomRes.data ?? []) as BomItem[]);
    if (this.styles().length > 0) {
      this.selectedStyleId.set(this.styles()[0].id);
    }
    this.loading.set(false);
  }

  selectStyle(id: string) {
    this.selectedStyleId.set(id);
    this.newMaterialId.set('');
    this.newKebutuhan.set('');
    this.detailView.set(true);
    requestAnimationFrame(() => {
      if (document.querySelector('.bom-panel')) {
        animate('.bom-panel', { opacity: [0, 1], y: [12, 0], duration: 320, ease: 'outQuad' });
      }
    });
  }

  exitDetail() {
    this.detailView.set(false);
    this.showMaterialForm.set(false);
    this.editingMaterialId.set(null);
  }

  toggleStyleForm() {
    const open = !this.showStyleForm();
    this.showStyleForm.set(open);
    if (open) requestAnimationFrame(() => this.animateFormIn('.style-form'));
  }

  animateFormIn(selector: string) {
    if (!document.querySelector(selector)) return;
    animate(selector, {
      opacity: [0, 1],
      y: [-12, 0],
      duration: 380,
      ease: 'outQuad',
    });
  }

  animateFormOut(selector: string, done: () => void) {
    if (!document.querySelector(selector)) {
      done();
      return;
    }
    animate(selector, {
      opacity: [1, 0],
      y: [0, -8],
      duration: 220,
      ease: 'inQuad',
    });
    setTimeout(done, 220);
  }

  highlight(el: Element | null) {
    if (!el) return;
    animate(el, {
      opacity: [0, 1],
      y: [10, 0],
      backgroundColor: ['rgba(59, 130, 246, 0.35)', 'rgba(59, 130, 246, 0)'],
      duration: 700,
      ease: 'outQuad',
    });
    setTimeout(() => (el as HTMLElement).style.removeProperty('background-color'), 720);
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

  onKebutuhanInput(event: Event) {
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

  async onKebutuhanChange(item: BomItem, event: Event) {
    const input = event.target as HTMLInputElement;
    const num = this.parseNum(input.value);
    const { error } = await supabase
      .from('bom_items')
      .update({ kebutuhan_per_pcs: num })
      .eq('id', item.id);
    if (error) {
      this.errorMsg.set('Gagal menyimpan kebutuhan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.bomItems.update((list) =>
      list.map((b) => (b.id === item.id ? { ...b, kebutuhan_per_pcs: num } : b))
    );
    input.value = this.formatNum(num);
  }

  async addStyle() {
    const kode = this.fStyleKode().trim();
    const nama = this.fStyleNama().trim();
    if (!kode || !nama) return;
    this.savingStyle.set(true);
    const { data, error } = await supabase
      .from('styles')
      .insert({
        kode,
        nama,
        kategori: this.fStyleKategori().trim() || null,
        ukuran: this.fStyleUkuran().trim() || null,
        target_qty: this.parseNum(this.fStyleTarget()),
      })
      .select('*')
      .single();
    this.savingStyle.set(false);
    if (error) {
      this.errorMsg.set('Gagal menambah style: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    const newStyle = data as Style;
    this.styles.update((list) =>
      [...list, newStyle].sort((a, b) => a.kode.localeCompare(b.kode))
    );
    this.selectStyle(newStyle.id);
    this.fStyleKode.set('');
    this.fStyleNama.set('');
    this.fStyleKategori.set('');
    this.fStyleUkuran.set('');
    this.fStyleTarget.set('');
    this.animateFormOut('.style-form', () => {
      this.showStyleForm.set(false);
      requestAnimationFrame(() => {
        const cards = document.querySelectorAll('.style-card');
        const idx = this.styles().findIndex((s) => s.id === newStyle.id);
        this.highlight(cards[idx] ?? null);
      });
    });
  }

  toggleMaterialForm() {
    const open = !this.showMaterialForm();
    this.showMaterialForm.set(open);
    if (open) {
      this.editingMaterialId.set(null);
      this.resetMaterialForm();
      this.fMatKode.set(this.nextMaterialKode());
      requestAnimationFrame(() => this.animateFormIn('.material-form'));
    } else {
      this.editingMaterialId.set(null);
    }
  }

  resetMaterialForm() {
    this.fMatNama.set('');
    this.fMatJenis.set('Kain');
    this.fMatWarna.set('');
    this.fMatSatuan.set('meter');
    this.fMatKlasifikasi.set('Bahan Baku');
    this.fMatSupplier.set('');
  }

  startEditMaterial(m: Material) {
    // Form bahan ada di panel BOM (halaman detail) — masuk ke sana dulu.
    if (!this.selectedStyleId() && this.styles().length > 0) {
      this.selectedStyleId.set(this.styles()[0].id);
    }
    this.detailView.set(true);
    this.editingMaterialId.set(m.id);
    this.fMatKode.set(m.kode);
    this.fMatNama.set(m.nama);
    this.fMatJenis.set(m.jenis ?? 'Kain');
    this.fMatWarna.set(m.warna ?? '');
    this.fMatSatuan.set(m.satuan);
    this.fMatKlasifikasi.set(m.klasifikasi ?? 'Bahan Baku');
    this.fMatSupplier.set(m.supplier ?? '');
    this.showMaterialForm.set(true);
    requestAnimationFrame(() => {
      this.animateFormIn('.material-form');
      document.querySelector('.material-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  cancelEditMaterial() {
    this.editingMaterialId.set(null);
    this.resetMaterialForm();
    this.animateFormOut('.material-form', () => this.showMaterialForm.set(false));
  }

  async saveMaterial() {
    const kode = this.fMatKode().trim();
    const nama = this.fMatNama().trim();
    if (!kode || !nama) return;
    const payload = {
      kode,
      nama,
      jenis: this.fMatJenis() || null,
      warna: this.fMatWarna().trim() || null,
      satuan: this.fMatSatuan(),
      klasifikasi: this.fMatKlasifikasi() || null,
      supplier: this.fMatSupplier().trim() || null,
    };
    this.savingMaterial.set(true);
    const editingId = this.editingMaterialId();
    if (editingId) {
      const { data, error } = await supabase
        .from('materials')
        .update(payload)
        .eq('id', editingId)
        .select('*')
        .single();
      this.savingMaterial.set(false);
      if (error) {
        this.errorMsg.set('Gagal mengubah bahan: ' + error.message);
        return;
      }
      this.errorMsg.set('');
      const updated = data as Material;
      this.materials.update((list) =>
        list
          .map((m) => (m.id === updated.id ? updated : m))
          .sort((a, b) => a.kode.localeCompare(b.kode))
      );
      this.bomItems.update((list) =>
        list.map((b) => (b.material_id === updated.id ? { ...b, materials: updated } : b))
      );
      this.editingMaterialId.set(null);
    } else {
      const { data, error } = await supabase
        .from('materials')
        .insert(payload)
        .select('*')
        .single();
      this.savingMaterial.set(false);
      if (error) {
        this.errorMsg.set('Gagal menambah bahan: ' + error.message);
        return;
      }
      this.errorMsg.set('');
      const newMat = data as Material;
      this.materials.update((list) =>
        [...list, newMat].sort((a, b) => a.kode.localeCompare(b.kode))
      );
      this.newMaterialId.set(newMat.id);
    }
    this.resetMaterialForm();
    this.fMatKode.set(this.nextMaterialKode());
    this.animateFormOut('.material-form', () => this.showMaterialForm.set(false));
  }

  async toggleMaterialAktif(m: Material) {
    const { data, error } = await supabase
      .from('materials')
      .update({ aktif: !m.aktif })
      .eq('id', m.id)
      .select('*')
      .single();
    if (error) {
      this.errorMsg.set('Gagal mengubah status bahan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    const updated = data as Material;
    this.materials.update((list) => list.map((x) => (x.id === updated.id ? updated : x)));
    this.bomItems.update((list) =>
      list.map((b) => (b.material_id === updated.id ? { ...b, materials: updated } : b))
    );
    if (!updated.aktif && this.newMaterialId() === updated.id) {
      this.newMaterialId.set('');
    }
  }

  async addBomItem() {
    const styleId = this.selectedStyleId();
    const materialId = this.newMaterialId();
    if (!styleId || !materialId) return;
    this.saving.set(true);
    const { data, error } = await supabase
      .from('bom_items')
      .insert({
        style_id: styleId,
        material_id: materialId,
        kebutuhan_per_pcs: this.parseNum(this.newKebutuhan()),
      })
      .select('*, materials(*)')
      .single();
    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menambah bahan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.bomItems.update((list) => [...list, data as BomItem]);
    this.newMaterialId.set('');
    this.newKebutuhan.set('');
    requestAnimationFrame(() => {
      const idx = this.selectedBom().findIndex((b) => b.id === (data as BomItem).id);
      const rows = document.querySelectorAll('tbody tr');
      this.highlight(rows[idx] ?? null);
    });
  }

  async removeBomItem(item: BomItem) {
    const { error } = await supabase.from('bom_items').delete().eq('id', item.id);
    if (error) {
      this.errorMsg.set('Gagal menghapus bahan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.bomItems.update((list) => list.filter((b) => b.id !== item.id));
  }
}