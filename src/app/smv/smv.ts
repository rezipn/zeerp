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
}

interface SmvOperation {
  id: string;
  style_id: string;
  urutan: number;
  nama_operasi: string;
  mesin: string | null;
  waktu_dasar_menit: number;
  allowance_persen: number;
  catatan: string | null;
}

interface SmvSettings {
  id: number;
  menit_kerja_per_hari: number;
  efisiensi_persen: number;
  biaya_per_menit: number;
}

@Component({
  imports: [Loader],
  selector: 'app-smv',
  styleUrl: './smv.scss',
  templateUrl: './smv.html',
})
export class Smv implements OnInit {
  profile = inject(ProfileService);

  styles = signal<Style[]>([]);
  operations = signal<SmvOperation[]>([]);
  settings = signal<SmvSettings>({
    id: 1,
    menit_kerja_per_hari: 420,
    efisiensi_persen: 80,
    biaya_per_menit: 0,
  });
  selectedStyleId = signal<string | null>(null);
  detailView = signal(false);
  loading = signal(true);
  errorMsg = signal('');
  // Filter daftar style & operasi
qStyle = signal('');
qOp = signal('');

filteredStyles = computed(() => {
  const k = this.qStyle().trim().toLowerCase();
  if (!k) return this.styles();
  return this.styles().filter((s) =>
    `${s.kode} ${s.nama} ${s.kategori ?? ''}`.toLowerCase().includes(k));
});

filteredOps = computed(() => {
  const k = this.qOp().trim().toLowerCase();
  if (!k) return this.selectedOps();
  return this.selectedOps().filter((o) =>
    `${o.nama_operasi} ${o.mesin ?? ''} ${o.catatan ?? ''}`.toLowerCase().includes(k));
});

resetStyleFilter() {
  this.qStyle.set('');
}

resetOpFilter() {
  this.qOp.set('');
}
  saving = signal(false);
  savingSettings = signal(false);

  // form operasi baru
  fNama = signal('');
  fMesin = signal('');
  fWaktu = signal('');
  fAllowance = signal('15');

  // form pengaturan
  sMenit = signal('420');
  sEfisiensi = signal('80');
  sBiaya = signal('0');

  // kalkulator kapasitas
  cTarget = signal('');
  cOperator = signal('');

  canEdit = computed(() => this.profile.canAccess(['admin']));

  selectedStyle = computed(
    () => this.styles().find((s) => s.id === this.selectedStyleId()) ?? null
  );

  selectedOps = computed(() =>
    this.operations()
      .filter((o) => o.style_id === this.selectedStyleId())
      .sort((a, b) => a.urutan - b.urutan)
  );

  smvOf = (o: SmvOperation) => o.waktu_dasar_menit * (1 + o.allowance_persen / 100);

  totalSmv = computed(() => this.selectedOps().reduce((sum, o) => sum + this.smvOf(o), 0));

  totalSmvByStyle = computed(() => {
    const map = new Map<string, number>();
    for (const o of this.operations()) {
      map.set(o.style_id, (map.get(o.style_id) ?? 0) + this.smvOf(o));
    }
    return map;
  });

  opCountByStyle = computed(() => {
    const map = new Map<string, number>();
    for (const o of this.operations()) {
      map.set(o.style_id, (map.get(o.style_id) ?? 0) + 1);
    }
    return map;
  });

  kapasitasPerHari = computed(() => {
    const total = this.totalSmv();
    const operator = this.parseNum(this.cOperator()) ?? 0;
    if (total <= 0 || operator <= 0) return 0;
    return (
      (operator *
        this.settings().menit_kerja_per_hari *
        (this.settings().efisiensi_persen / 100)) /
      total
    );
  });

  hariSelesai = computed(() => {
    const kap = this.kapasitasPerHari();
    const target = this.parseNum(this.cTarget()) ?? 0;
    if (kap <= 0 || target <= 0) return 0;
    return target / kap;
  });

  biayaPerPcs = computed(() => this.totalSmv() * this.settings().biaya_per_menit);

  async ngOnInit() {
    const [stylesRes, opsRes, settingsRes] = await Promise.all([
      supabase.from('styles').select('*').order('kode'),
      supabase.from('smv_operations').select('*').order('urutan'),
      supabase.from('smv_settings').select('*').eq('id', 1).single(),
    ]);

    if (stylesRes.error || opsRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' + (stylesRes.error?.message ?? opsRes.error?.message)
      );
      this.loading.set(false);
      return;
    }

    this.styles.set((stylesRes.data ?? []) as Style[]);
    this.operations.set((opsRes.data ?? []) as SmvOperation[]);
    if (!settingsRes.error && settingsRes.data) {
      const s = settingsRes.data as SmvSettings;
      this.settings.set(s);
      this.sMenit.set(this.formatNum(s.menit_kerja_per_hari));
      this.sEfisiensi.set(this.formatNum(s.efisiensi_persen));
      this.sBiaya.set(this.formatNum(s.biaya_per_menit));
    }
    if (this.styles().length > 0) {
      this.selectedStyleId.set(this.styles()[0].id);
    }
    this.loading.set(false);
  }

  selectStyle(id: string) {
    this.selectedStyleId.set(id);
    this.detailView.set(true);
    requestAnimationFrame(() => {
      if (document.querySelector('.smv-panel')) {
        animate('.smv-panel', { opacity: [0, 1], y: [12, 0], duration: 320, ease: 'outQuad' });
      }
    });
  }

  exitDetail() {
    this.detailView.set(false);
  }

  async addOperation() {
    const styleId = this.selectedStyleId();
    const nama = this.fNama().trim();
    if (!styleId || !nama) return;
    const urutan = this.selectedOps().length
      ? Math.max(...this.selectedOps().map((o) => o.urutan)) + 1
      : 1;
    this.saving.set(true);
    const { data, error } = await supabase
      .from('smv_operations')
      .insert({
        style_id: styleId,
        urutan,
        nama_operasi: nama,
        mesin: this.fMesin().trim() || null,
        waktu_dasar_menit: this.parseNum(this.fWaktu()) ?? 0,
        allowance_persen: this.parseNum(this.fAllowance()) ?? 15,
      })
      .select('*')
      .single();
    this.saving.set(false);
    if (error) {
      this.errorMsg.set('Gagal menambah operasi: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.operations.update((list) => [...list, data as SmvOperation]);
    this.fNama.set('');
    this.fMesin.set('');
    this.fWaktu.set('');
    this.fAllowance.set('15');
  }

  async onWaktuChange(op: SmvOperation, event: Event) {
    const input = event.target as HTMLInputElement;
    const num = this.parseNum(input.value) ?? 0;
    const { error } = await supabase
      .from('smv_operations')
      .update({ waktu_dasar_menit: num })
      .eq('id', op.id);
    if (error) {
      this.errorMsg.set('Gagal menyimpan waktu dasar: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.operations.update((list) =>
      list.map((o) => (o.id === op.id ? { ...o, waktu_dasar_menit: num } : o))
    );
    input.value = this.formatNum(num);
  }

  async onAllowanceChange(op: SmvOperation, event: Event) {
    const input = event.target as HTMLInputElement;
    const num = this.parseNum(input.value) ?? 0;
    const { error } = await supabase
      .from('smv_operations')
      .update({ allowance_persen: num })
      .eq('id', op.id);
    if (error) {
      this.errorMsg.set('Gagal menyimpan allowance: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.operations.update((list) =>
      list.map((o) => (o.id === op.id ? { ...o, allowance_persen: num } : o))
    );
    input.value = this.formatNum(num);
  }

  async removeOperation(op: SmvOperation) {
    const { error } = await supabase.from('smv_operations').delete().eq('id', op.id);
    if (error) {
      this.errorMsg.set('Gagal menghapus operasi: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.operations.update((list) => list.filter((o) => o.id !== op.id));
  }

  async saveSettings() {
    this.savingSettings.set(true);
    const payload = {
      id: 1,
      menit_kerja_per_hari: Math.round(this.parseNum(this.sMenit()) ?? 420),
      efisiensi_persen: this.parseNum(this.sEfisiensi()) ?? 80,
      biaya_per_menit: this.parseNum(this.sBiaya()) ?? 0,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('smv_settings')
      .upsert(payload)
      .select('*')
      .single();
    this.savingSettings.set(false);
    if (error) {
      this.errorMsg.set('Gagal menyimpan pengaturan: ' + error.message);
      return;
    }
    this.errorMsg.set('');
    this.settings.set(data as SmvSettings);
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return n.toLocaleString('id-ID', { maximumFractionDigits: 4 });
  }

  formatMoney(n: number): string {
    return (
      'Rp ' +
      n.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    );
  }

  formatPcs(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
}

formatHari(n: number): string {
  if (n <= 0) return '0 hari';
  if (n >= 1) {
    return (
      n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) + ' hari'
    );
  }
  const totalMenit = n * this.settings().menit_kerja_per_hari;
  const jam = Math.floor(totalMenit / 60);
  const sisaMenit = Math.round(totalMenit % 60);
  if (jam > 0) return `±${jam} jam ${sisaMenit} menit`;
  return `±${Math.round(totalMenit)} menit`;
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

  onNumInput(event: Event) {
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
}