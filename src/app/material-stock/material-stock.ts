import { Component, OnInit, computed, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { animate } from 'animejs';

interface Material {
  id: string;
  kode: string;
  nama: string;
  jenis: string | null;
  satuan: string;
  stok_minimum: number;
}

interface MovementRow {
  id: string;
  tanggal: string;
  material_id: string;
  qty_masuk: number;
  qty_keluar: number;
  sumber_transaksi: string | null;
  gudang_asal: string | null;
  gudang_tujuan: string | null;
  gudang: string | null;
  rak: string | null;
  catatan: string | null;
  created_at: string;
}

interface RackStock {
  gudang: string | null;
  rak: string | null;
  qty: number;
}

type GudangFilter = 'Semua' | 'Fabric' | 'Asesoris';

@Component({
  imports: [Loader],
  selector: 'app-material-stock',
  styleUrl: './material-stock.scss',
  templateUrl: './material-stock.html',
})
export class MaterialStock implements OnInit {
  materials = signal<Material[]>([]);
  movements = signal<MovementRow[]>([]);
  loading = signal(true);
  errorMsg = signal('');

  // Filter daftar stok
q = signal('');
fStatus = signal('');

statusOptions = ['Habis', 'Stok Rendah', 'Aman'];

filteredStockRows = computed(() => {
  const k = this.q().trim().toLowerCase();
  const st = this.fStatus();
  return this.stockRows().filter((r) => {
    if (st) {
      const status =
        r.stok <= 0
          ? 'Habis'
          : r.stok_minimum > 0 && r.stok <= r.stok_minimum
            ? 'Stok Rendah'
            : 'Aman';
      if (status !== st) return false;
    }
    if (!k) return true;
    const rak = r.racks.map((x) => this.rackLabel(x.gudang, x.rak)).join(' ');
    const teks = `${r.kode} ${r.nama} ${rak}`.toLowerCase();
    return teks.includes(k);
  });
});

resetFilter() {
  this.q.set('');
  this.fStatus.set('');
}

  selectedMaterialId = signal<string | null>(null);
  detailView = signal(false);
  gudangFilter = signal<GudangFilter>('Semua');

  readonly gudangTabs: GudangFilter[] = ['Semua', 'Fabric', 'Asesoris'];

  stockRows = computed(() => {
    const filter = this.gudangFilter();
    const perMaterial = new Map<string, Map<string, RackStock>>();
    for (const m of this.movements()) {
      const key = `${m.gudang ?? ''}|${m.rak ?? ''}`;
      let racks = perMaterial.get(m.material_id);
      if (!racks) {
        racks = new Map<string, RackStock>();
        perMaterial.set(m.material_id, racks);
      }
      const cur = racks.get(key) ?? { gudang: m.gudang, rak: m.rak, qty: 0 };
      cur.qty += Number(m.qty_masuk) - Number(m.qty_keluar);
      racks.set(key, cur);
    }

    const rows = this.materials().map((mat) => {
      const allRacks = [...(perMaterial.get(mat.id)?.values() ?? [])]
        .filter((r) => r.qty !== 0)
        .sort((a, b) =>
          this.rackLabel(a.gudang, a.rak).localeCompare(this.rackLabel(b.gudang, b.rak))
        );
      const racks =
        filter === 'Semua' ? allRacks : allRacks.filter((r) => r.gudang === filter);
      const stok = racks.reduce((sum, r) => sum + r.qty, 0);
      return { ...mat, stok, racks };
    });

    return filter === 'Semua' ? rows : rows.filter((r) => r.stok > 0);
  });

  selectedMaterial = computed(
    () => this.materials().find((m) => m.id === this.selectedMaterialId()) ?? null
  );

  cardRows = computed(() => {
    const id = this.selectedMaterialId();
    if (!id) return [];
    const rows = this.movements()
      .filter((m) => m.material_id === id)
      .sort((a, b) => (a.tanggal + a.created_at).localeCompare(b.tanggal + b.created_at));
    let saldo = 0;
    const withSaldo = rows.map((m) => {
      saldo += Number(m.qty_masuk) - Number(m.qty_keluar);
      return { ...m, saldo };
    });
    return withSaldo.reverse();
  });

  async ngOnInit() {
    const [materialsRes, movementsRes] = await Promise.all([
      supabase
        .from('materials')
        .select('id, kode, nama, jenis, satuan, stok_minimum')
        .order('kode'),
      supabase
        .from('stock_movements')
        .select('*')
        .eq('jenis', 'bahan')
        .order('created_at', { ascending: false }),
    ]);

    if (materialsRes.error || movementsRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' + (materialsRes.error?.message ?? movementsRes.error?.message)
      );
      this.loading.set(false);
      return;
    }

    this.materials.set(materialsRes.data ?? []);
    this.movements.set((movementsRes.data ?? []) as MovementRow[]);
    this.loading.set(false);
  }

  selectMaterial(id: string) {
    this.selectedMaterialId.set(id);
    this.detailView.set(true);
    requestAnimationFrame(() => {
      if (document.querySelector('.stock-card-panel')) {
        animate('.stock-card-panel', { opacity: [0, 1], y: [12, 0], duration: 320, ease: 'outQuad' });
      }
    });
  }

  exitDetail() {
    this.detailView.set(false);
    this.selectedMaterialId.set(null);
  }

  rackLabel(gudang: string | null, rak: string | null): string {
    if (!gudang && !rak) return 'Tanpa Lokasi';
    if (gudang && rak) return `${gudang} — Rak ${rak}`;
    if (gudang) return `${gudang} — Tanpa Rak`;
    return `Rak ${rak}`;
  }

  formatNum(n: number | null): string {
    if (n === null || n === undefined) return '';
    return Number(n).toLocaleString('id-ID', { maximumFractionDigits: 4 });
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
    const map: Record<string, string> = {
      barang_masuk: 'Barang Masuk',
      cutting: 'Cutting',
      produksi: 'Produksi',
      finishing: 'Finishing',
      koreksi: 'Koreksi',
    };
    return s ? (map[s] ?? s) : '-';
  }
}