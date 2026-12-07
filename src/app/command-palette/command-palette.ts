import {
  Component,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { animate } from 'animejs';
import { ProfileService, Role } from '../profile.service';

interface PaletteItem {
  label: string;
  route: string;
  group: string;
  keywords: string;
  roles: Role[];
}

@Component({
  selector: 'app-command-palette',
  styleUrl: './command-palette.scss',
  templateUrl: './command-palette.html',
})
export class CommandPalette implements OnInit {
  private router = inject(Router);
  private profile = inject(ProfileService);

  closed = output<void>();

  @ViewChild('searchInput') searchInput!: ElementRef<HTMLInputElement>;

  query = signal('');
  selectedIndex = signal(0);

  items: PaletteItem[] = [
    {
      label: 'Dashboard',
      route: '/dashboard',
      group: 'Umum',
      keywords: 'ringkasan kpi chart home',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse', 'fg', 'cutting', 'produksi', 'qc', 'viewer'],
    },
    {
  label: 'Panduan Penggunaan',
  route: '/panduan',
  group: 'Umum',
  keywords: 'panduan cara pakai bantuan help tutorial alur flowchart',
  roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse', 'fg', 'cutting', 'produksi', 'qc', 'viewer'],
},
    {
      label: 'Style & BOM',
      route: '/master/style-bom',
      group: 'Master Data',
      keywords: 'style bahan bom resep master',
      roles: ['admin', 'manager', 'merchandiser', 'ppic'],
    },
    {
      label: 'SMV',
      route: '/master/smv',
      group: 'Master Data',
      keywords: 'smv standard minute value menit kapasitas costing perencanaan',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'produksi'],
    },
    {
      label: 'Kelola User',
      route: '/admin/users',
      group: 'Master Data',
      keywords: 'user pengguna role admin akun kelola',
      roles: ['admin'],
    },
    {
      label: 'Order & Style',
      route: '/operasional/order',
      group: 'Operasional',
      keywords: 'order buyer pesanan',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse', 'fg', 'cutting', 'produksi', 'qc'],
    },
    {
      label: 'Pembelian',
      route: '/operasional/pembelian',
      group: 'Operasional',
      keywords: 'po purchase order beli supplier pembelian',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse'],
    },
    {
      label: 'Barang Masuk',
      route: '/operasional/barang-masuk',
      group: 'Operasional',
      keywords: 'penerimaan supplier masuk beli',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse'],
    },
    {
      label: 'Gudang Bahan',
      route: '/operasional/gudang-bahan',
      group: 'Operasional',
      keywords: 'stok bahan kartu stok gudang',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse'],
    },
    {
      label: 'Cutting',
      route: '/operasional/cutting',
      group: 'Operasional',
      keywords: 'potong panel cutting',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'cutting'],
    },
    {
      label: 'Produksi',
      route: '/operasional/produksi',
      group: 'Operasional',
      keywords: 'sewing jahit produksi wip',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'produksi'],
    },
    {
  label: 'Produksi Per Jam',
  route: '/operasional/produksi-per-jam',
  group: 'Operasional',
  keywords: 'produksi per jam hourly output line sewing eff efisiensi monitoring',
  roles: ['admin', 'manager', 'merchandiser', 'ppic', 'produksi', 'qc'],
},
    {
      label: 'Tugas',
      route: '/operasional/tugas',
      group: 'Operasional',
      keywords: 'tugas catatan ppic departemen order',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse', 'fg', 'cutting', 'produksi', 'qc'],
    },
    {
      label: 'Dashboard Produksi',
      route: '/operasional/dashboard-produksi',
      group: 'Operasional',
      keywords: 'dashboard produksi pace progres line target deadline',
      roles: ['admin', 'manager', 'ppic'],
    },
    {
      label: 'Finishing & QC',
      route: '/operasional/finishing-qc',
      group: 'Operasional',
      keywords: 'qc finishing periksa reject lulus',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'qc'],
    },
    {
      label: 'Gudang FG',
      route: '/operasional/gudang-fg',
      group: 'Operasional',
      keywords: 'finish good kirim pengiriman fg',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'fg'],
    },
    {
      label: 'Barang Sisa',
      route: '/operasional/barang-sisa',
      group: 'Operasional',
      keywords: 'sisa reject buang jual',
      roles: ['admin', 'manager', 'merchandiser', 'ppic', 'qc', 'fg'],
    },
    {
      label: 'Invoice',
      route: '/operasional/invoice',
      group: 'Operasional',
      keywords: 'invoice tagihan faktur billing',
      roles: ['admin', 'manager', 'merchandiser', 'fg'],
    },
    {
  label: 'Traceability',
  route: '/operasional/traceability',
  group: 'Operasional',
  keywords: 'traceability telusur jejak lot lacak audit riwayat order',
  roles: ['admin', 'manager', 'merchandiser', 'ppic', 'warehouse', 'fg', 'cutting', 'produksi', 'qc'],
},
  ];

  filtered = computed(() => {
    const allowed = this.items.filter((i) => this.profile.canAccess(i.roles));
    const q = this.query().trim().toLowerCase();
    if (!q) return allowed;
    return allowed.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.keywords.includes(q) ||
        i.group.toLowerCase().includes(q),
    );
  });

  ngOnInit() {
    requestAnimationFrame(() => {
      this.searchInput?.nativeElement.focus();
      animate('.palette-panel', {
        opacity: [0, 1],
        y: [-14, 0],
        scale: [0.98, 1],
        duration: 260,
        ease: 'outQuad',
      });
    });
  }

  onQuery(event: Event) {
    this.query.set((event.target as HTMLInputElement).value);
    this.selectedIndex.set(0);
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    const list = this.filtered();
    if (event.key === 'Escape') {
      this.close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectedIndex.update((i) => Math.min(i + 1, list.length - 1));
      this.scrollSelected();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selectedIndex.update((i) => Math.max(i - 1, 0));
      this.scrollSelected();
    } else if (event.key === 'Enter') {
      const item = list[this.selectedIndex()];
      if (item) this.go(item);
    }
  }

  scrollSelected() {
    requestAnimationFrame(() => {
      document.querySelector('.palette-item.selected')?.scrollIntoView({ block: 'nearest' });
    });
  }

  go(item: PaletteItem) {
    this.router.navigate([item.route]);
    this.close();
  }

  close() {
    this.closed.emit();
  }
}