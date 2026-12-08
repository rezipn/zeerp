import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { supabase } from '../supabase';
import { Loader } from '../loader/loader';
import { ProfileService } from '../profile.service';
import * as echarts from 'echarts';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ThemeService } from '../theme.service';

gsap.registerPlugin(ScrollTrigger);

interface OrderRef {
  id: string;
  no_order: string;
  qty_order: number;
  status: string;
  target_selesai: string | null;
  created_at: string;
  styles: { kode: string; nama: string } | null;
  buyers: { nama: string } | null;
}

interface PoRef {
  id: string;
  no_po: string;
  tanggal: string;
  total: number;
  mata_uang: string;
  suppliers: { nama: string } | null;
}

interface InvRef {
  id: string;
  no_invoice: string;
  tanggal: string;
  subtotal: number;
  total: number;
  mata_uang: string;
  orders: { no_order: string } | null;
}

interface BatchRef {
  order_id: string;
  tanggal: string;
}

type Periode = '7h' | '1b' | '1t' | '5t';

interface Movement {
  id: string;
  tanggal: string;
  jenis: string;
  material_id: string | null;
  order_id: string | null;
  qty_masuk: number;
  qty_keluar: number;
  sumber_transaksi: string | null;
  created_at: string;
  materials: { kode: string; nama: string; satuan: string } | null;
  orders: { no_order: string } | null;
}

@Component({
  imports: [Loader],
  selector: 'app-dashboard',
  styleUrl: './dashboard.scss',
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnInit, OnDestroy {
  profile = inject(ProfileService);

  orders = signal<OrderRef[]>([]);
  movements = signal<Movement[]>([]);
  purchaseOrders = signal<PoRef[]>([]);
  invoices = signal<InvRef[]>([]);
  cuttingBatches = signal<BatchRef[]>([]);
  productionBatches = signal<BatchRef[]>([]);
  qcBatches = signal<BatchRef[]>([]);
  shipments = signal<BatchRef[]>([]);
  loading = signal(true);
  errorMsg = signal('');
  private themeService = inject(ThemeService);

  periode = signal<Periode>('1b');

  /** Gambar chart untuk cetak rangkuman (diisi saat tombol Cetak ditekan). */
printCharts = signal<Record<string, string>>({});
printTanggal = signal('');

canSeeFinance = computed(() => this.profile.canAccess(['admin', 'manager']));

  periodeStart = computed(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    switch (this.periode()) {
      case '7h':
        d.setDate(d.getDate() - 6);
        break;
      case '1b':
        d.setDate(d.getDate() - 29);
        break;
      case '1t':
        d.setFullYear(d.getFullYear() - 1);
        d.setDate(d.getDate() + 1);
        break;
      case '5t':
        d.setFullYear(d.getFullYear() - 5);
        d.setDate(d.getDate() + 1);
        break;
    }
    return d;
  });


  periodeLabel = computed(() => {
    const map: Record<Periode, string> = {
      '7h': '7 hari terakhir',
      '1b': '1 bulan terakhir',
      '1t': '1 tahun terakhir',
      '5t': '5 tahun terakhir',
    };
    return map[this.periode()];
  });

  private inPeriode(tanggal: string): boolean {
    return new Date(tanggal + 'T00:00:00') >= this.periodeStart();
  }

  finInvoices = computed(() => this.invoices().filter((i) => this.inPeriode(i.tanggal)));
  finPos = computed(() => this.purchaseOrders().filter((p) => this.inPeriode(p.tanggal)));

  pendapatanIdr = computed(() =>
    this.finInvoices()
      .filter((i) => i.mata_uang === 'IDR')
      .reduce((s, i) => s + Number(i.subtotal), 0),
  );
  pendapatanUsd = computed(() =>
    this.finInvoices()
      .filter((i) => i.mata_uang === 'USD')
      .reduce((s, i) => s + Number(i.subtotal), 0),
  );
  pengeluaranIdr = computed(() =>
    this.finPos()
      .filter((p) => p.mata_uang === 'IDR')
      .reduce((s, p) => s + Number(p.total), 0),
  );
  pengeluaranUsd = computed(() =>
    this.finPos()
      .filter((p) => p.mata_uang === 'USD')
      .reduce((s, p) => s + Number(p.total), 0),
  );
  labaIdr = computed(() => this.pendapatanIdr() - this.pengeluaranIdr());
  labaUsd = computed(() => this.pendapatanUsd() - this.pengeluaranUsd());

  keuanganChart = computed(() => {
    const labels: string[] = [];
    const keys: string[] = [];
    const now = new Date();
    if (this.periode() === '7h' || this.periode() === '1b') {
      const days = this.periode() === '7h' ? 7 : 30;
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(d.getDate() - i);
        keys.push(d.toLocaleDateString('en-CA'));
        labels.push(
          this.periode() === '7h'
            ? d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' })
            : d.toLocaleDateString('id-ID', { day: 'numeric', month: 'numeric' }),
        );
      }
    } else {
      const months = this.periode() === '1t' ? 12 : 60;
      for (let i = months - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        keys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        labels.push(
          d.toLocaleDateString('id-ID', { month: 'short', year: '2-digit' }),
        );
      }
    }
    const keyOf = (tanggal: string) =>
      this.periode() === '7h' || this.periode() === '1b' ? tanggal : tanggal.slice(0, 7);
    const pendapatan = keys.map((k) =>
      this.finInvoices()
        .filter((i) => i.mata_uang === 'IDR' && keyOf(i.tanggal) === k)
        .reduce((s, i) => s + Number(i.subtotal), 0),
    );
    const pengeluaran = keys.map((k) =>
      this.finPos()
        .filter((p) => p.mata_uang === 'IDR' && keyOf(p.tanggal) === k)
        .reduce((s, p) => s + Number(p.total), 0),
    );
    const laba = pendapatan.map((v, idx) => v - pengeluaran[idx]);
    return { labels, pendapatan, pengeluaran, laba };
  });

  poTerakhir = computed(() => this.finPos().slice(0, 6));
  invoiceTerakhir = computed(() => this.finInvoices().slice(0, 6));

  private firstTanggal(batches: BatchRef[], orderId: string): string | null {
    const list = batches.filter((b) => b.order_id === orderId).map((b) => b.tanggal).sort();
    return list[0] ?? null;
  }

  private lastTanggal(batches: BatchRef[], orderId: string): string | null {
    const list = batches.filter((b) => b.order_id === orderId).map((b) => b.tanggal).sort();
    return list[list.length - 1] ?? null;
  }

  private daysBetween(a: string, b: string): number {
    const ms = new Date(b + 'T00:00:00').getTime() - new Date(a + 'T00:00:00').getTime();
    return Math.max(0, Math.round(ms / 86400000));
  }

  leadRows = computed(() => {
    const today = new Date().toLocaleDateString('en-CA');
    return this.orders()
      .filter((o) => new Date(o.created_at) >= this.periodeStart())
      .slice(0, 12)
      .map((o) => {
        const t0 = o.created_at.slice(0, 10);
        const t1 = this.firstTanggal(this.cuttingBatches(), o.id);
        const t2 = this.firstTanggal(this.productionBatches(), o.id);
        const t3 = this.firstTanggal(this.qcBatches(), o.id);
        const t4 = this.lastTanggal(this.shipments(), o.id) ?? today;
        const segOrder = this.daysBetween(t0, t1 ?? today);
        const segCutting = t1 ? this.daysBetween(t1, t2 ?? today) : 0;
        const segProduksi = t2 ? this.daysBetween(t2, t3 ?? today) : 0;
        const segFinishing = t3 ? this.daysBetween(t3, t4) : 0;
        return {
          no_order: o.no_order,
          status: o.status,
          segOrder,
          segCutting,
          segProduksi,
          segFinishing,
          total: segOrder + segCutting + segProduksi + segFinishing,
        };
      });
  });

  rataLeadTime = computed(() => {
    const selesai = this.leadRows().filter((r) => r.status === 'Selesai');
    if (selesai.length === 0) return null;
    return Math.round(selesai.reduce((s, r) => s + r.total, 0) / selesai.length);
  });

  private charts: echarts.ECharts[] = [];
  private renderedCharts = new Set<string>();
  private scrollTriggers: ScrollTrigger[] = [];

  orderAktif = computed(() => this.orders().filter((o) => o.status !== 'Selesai').length);
  orderSelesai = computed(() => this.orders().filter((o) => o.status === 'Selesai').length);

  bahanTersedia = computed(() => {
    const map = new Map<string, number>();
    for (const m of this.movements()) {
      if (m.jenis !== 'bahan' || !m.material_id) continue;
      map.set(
        m.material_id,
        (map.get(m.material_id) ?? 0) + Number(m.qty_masuk) - Number(m.qty_keluar),
      );
    }
    return [...map.values()].filter((v) => v > 0).length;
  });

  fgSiapKirim = computed(() => {
    let total = 0;
    for (const m of this.movements()) {
      if (m.jenis !== 'fg') continue;
      total += Number(m.qty_masuk) - Number(m.qty_keluar);
    }
    return total;
  });

  wipTotal = computed(() => {
    let total = 0;
    for (const m of this.movements()) {
      if (m.jenis !== 'wip') continue;
      total += Number(m.qty_masuk) - Number(m.qty_keluar);
    }
    return total;
  });

  progressRows = computed(() =>
    this.orders()
      .filter((o) => o.status !== 'Selesai')
      .map((o) => {
        let panel = 0;
        let produksi = 0;
        let fg = 0;
        let terkirim = 0;
        for (const m of this.movements()) {
          if (m.order_id !== o.id) continue;
          if (m.jenis === 'panel') panel += Number(m.qty_masuk);
          if (m.jenis === 'wip') produksi += Number(m.qty_masuk);
          if (m.jenis === 'fg') {
            fg += Number(m.qty_masuk) - Number(m.qty_keluar);
            terkirim += Number(m.qty_keluar);
          }
        }
        const target = Number(o.qty_order) || 0;
        const persen = target > 0 ? Math.min(100, Math.round((terkirim / target) * 100)) : 0;
        return { ...o, panel, produksi, fg, terkirim, persen };
      }),
  );

  recentMovements = computed(() => this.movements().slice(0, 8));

  orderPerStatus = computed(() => {
    const statuses = ['Baru', 'Cutting', 'Produksi', 'Finishing', 'Selesai'];
    return statuses
      .map((s) => ({ name: s, value: this.orders().filter((o) => o.status === s).length }))
      .filter((d) => d.value > 0);
  });

  stokBahanTop = computed(() => {
    const map = new Map<string, { kode: string; satuan: string; stok: number }>();
    for (const m of this.movements()) {
      if (m.jenis !== 'bahan' || !m.material_id || !m.materials) continue;
      const cur = map.get(m.material_id) ?? {
        kode: m.materials.kode,
        satuan: m.materials.satuan,
        stok: 0,
      };
      cur.stok += Number(m.qty_masuk) - Number(m.qty_keluar);
      map.set(m.material_id, cur);
    }
    return [...map.values()]
      .filter((d) => d.stok > 0)
      .sort((a, b) => b.stok - a.stok)
      .slice(0, 8);
  });

  mutasi7Hari = computed(() => {
    const labels: string[] = [];
    const masuk: number[] = [];
    const keluar: number[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toLocaleDateString('en-CA');
      labels.push(d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric' }));
      let inCount = 0;
      let outCount = 0;
      for (const m of this.movements()) {
        if (m.tanggal !== key) continue;
        if (Number(m.qty_masuk) > 0) inCount++;
        if (Number(m.qty_keluar) > 0) outCount++;
      }
      masuk.push(inCount);
      keluar.push(outCount);
    }
    return { labels, masuk, keluar };
  });

  async ngOnInit() {
    const [ordersRes, movRes, poRes, invRes, cutRes, prodRes, qcRes, shipRes] = await Promise.all([
      supabase
        .from('orders')
        .select('id, no_order, qty_order, status, target_selesai, created_at, styles(kode, nama), buyers(nama)')
        .order('created_at', { ascending: false }),
      supabase
        .from('stock_movements')
        .select('*, materials(kode, nama, satuan), orders(no_order)')
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('purchase_orders')
        .select('id, no_po, tanggal, total, mata_uang, suppliers(nama)')
        .order('tanggal', { ascending: false }),
      supabase
        .from('invoices')
        .select('id, no_invoice, tanggal, subtotal, total, mata_uang, orders(no_order)')
        .order('tanggal', { ascending: false }),
      supabase.from('cutting_batches').select('order_id, tanggal'),
      supabase.from('production_batches').select('order_id, tanggal'),
      supabase.from('qc_batches').select('order_id, tanggal'),
      supabase.from('shipments').select('order_id, tanggal'),
    ]);

    if (ordersRes.error || movRes.error) {
      this.errorMsg.set(
        'Gagal memuat data: ' + (ordersRes.error?.message ?? movRes.error?.message),
      );
      this.loading.set(false);
      return;
    }

    this.orders.set((ordersRes.data ?? []) as unknown as OrderRef[]);
    this.movements.set((movRes.data ?? []) as Movement[]);
    if (!poRes.error) this.purchaseOrders.set((poRes.data ?? []) as unknown as PoRef[]);
    if (!invRes.error) this.invoices.set((invRes.data ?? []) as unknown as InvRef[]);
    if (!cutRes.error) this.cuttingBatches.set((cutRes.data ?? []) as BatchRef[]);
    if (!prodRes.error) this.productionBatches.set((prodRes.data ?? []) as BatchRef[]);
    if (!qcRes.error) this.qcBatches.set((qcRes.data ?? []) as BatchRef[]);
    if (!shipRes.error) this.shipments.set((shipRes.data ?? []) as BatchRef[]);
    this.loading.set(false);
    requestAnimationFrame(() => this.setupScrollAnimations());
  }

  ngOnDestroy() {
    for (const t of this.scrollTriggers) t.kill();
    this.scrollTriggers = [];
    for (const c of this.charts) c.dispose();
    this.charts = [];
  }

  /**
   * Animasi dashboard berbasis scroll:
   * - kartu KPI & panel muncul (fade + naik) saat masuk layar,
   * - grafik baru digambar saat panelnya masuk layar,
   * - bar progres terisi saat panelnya masuk layar.
   */
  setupScrollAnimations() {
    const blocks = gsap.utils.toArray<HTMLElement>('.page .kpi-card, .page .panel');
    if (blocks.length > 0) {
      gsap.set(blocks, { opacity: 0, y: 24 });
      const batch = ScrollTrigger.batch(blocks, {
        start: 'top 88%',
        once: true,
        onEnter: (els) =>
          gsap.to(els, {
            opacity: 1,
            y: 0,
            duration: 0.55,
            ease: 'power2.out',
            stagger: 0.08,
            overwrite: true,
          }),
      });
      this.scrollTriggers.push(...batch);
    }

    const fills = gsap.utils.toArray<HTMLElement>('.page .progress-fill');
    if (fills.length > 0) {
      gsap.set(fills, { scaleX: 0, transformOrigin: 'left center' });
      const batch = ScrollTrigger.batch(fills, {
        start: 'top 94%',
        once: true,
        onEnter: (els) =>
          gsap.to(els, {
            scaleX: 1,
            duration: 0.8,
            ease: 'power2.out',
            stagger: 0.08,
            overwrite: true,
          }),
      });
      this.scrollTriggers.push(...batch);
    }

    for (const id of ['chart-keuangan', 'chart-leadtime', 'chart-status', 'chart-stok', 'chart-mutasi']) {
      const el = document.getElementById(id);
      if (!el) continue;
      const trigger = ScrollTrigger.create({
        trigger: el.closest('.panel') ?? el,
        start: 'top 88%',
        once: true,
        onEnter: () => this.renderChart(id),
      });
      this.scrollTriggers.push(trigger);
    }

    ScrollTrigger.refresh();
  }

  /** Ambil gambar semua chart lalu buka dialog cetak rangkuman. */
cetakRangkuman(): void {
  const ids = ['chart-keuangan', 'chart-leadtime', 'chart-status', 'chart-stok', 'chart-mutasi'];
  // Grafik yang belum pernah di-scroll tetap harus ikut tercetak:
  // gambar dulu semuanya (tanpa animasi) sebelum diambil gambarnya.
  for (const id of ids) this.renderChart(id, false);
  const dark = this.themeService.theme() === 'dark';
  const hasil: Record<string, string> = {};
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    const inst = echarts.getInstanceByDom(el);
    if (!inst) continue;
    try {
      inst.setOption({ animation: false });
      hasil[id] = inst.getDataURL({
        type: 'png',
        pixelRatio: 2,
        backgroundColor: dark ? '#101c33' : '#ffffff',
      });
    } catch {
      // chart kosong — lewati saja
    }
  }
  this.printCharts.set(hasil);
  this.printTanggal.set(
    new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
  );
  setTimeout(() => window.print(), 200);
}

chartImg(id: string): string {
  return this.printCharts()[id] ?? '';
}

  setPeriode(p: Periode) {
    this.periode.set(p);
    // Hanya grafik yang sudah pernah tampil yang digambar ulang;
    // sisanya akan memakai periode baru saat nanti di-scroll.
    requestAnimationFrame(() => {
      for (const id of ['chart-keuangan', 'chart-leadtime']) {
        if (this.renderedCharts.has(id)) this.renderChart(id);
      }
    });
  }

  @HostListener('window:resize')
  onResize() {
    for (const c of this.charts) c.resize();
  }

  /** Gambar satu grafik (dipanggil saat panelnya masuk layar, ganti periode, atau cetak). */
  renderChart(id: string, animateChart = true) {
    const el = document.getElementById(id);
    if (!el) return;
    const existing = echarts.getInstanceByDom(el);
    if (existing) {
      existing.dispose();
      this.charts = this.charts.filter((c) => c !== existing);
    }
    this.renderedCharts.add(id);

    const dark = this.themeService.theme() === 'dark';
const textColor = dark ? 'rgba(242, 246, 252, 0.75)' : 'rgba(15, 23, 42, 0.75)';
const axisColor = dark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.12)';

    const statusEl = id === 'chart-status' ? el : null;
    if (statusEl) {
      const chart = echarts.init(statusEl);
      chart.setOption({
        animationDuration: animateChart ? 1200 : 0,
        animationEasing: 'cubicOut',
        tooltip: { trigger: 'item' },
        legend: { bottom: 0, textStyle: { color: textColor } },
        series: [
          {
            type: 'pie',
            radius: ['45%', '70%'],
            center: ['50%', '44%'],
            itemStyle: { borderColor: dark ? 'rgba(10, 22, 40, 0.9)' : 'rgba(255, 255, 255, 0.9)', borderWidth: 2, borderRadius: 6 },
            label: { color: textColor, formatter: '{b}: {c}' },
            data: this.orderPerStatus().map((d) => ({
              ...d,
              itemStyle: {
                color:
                  d.name === 'Baru'
                    ? '#94a3b8'
                    : d.name === 'Cutting'
                      ? '#60a5fa'
                      : d.name === 'Produksi'
                        ? '#fbbf24'
                        : d.name === 'Finishing'
                          ? '#a78bfa'
                          : '#34d399',
              },
            })),
          },
        ],
      });
      this.charts.push(chart);
    }

    const stokEl = id === 'chart-stok' ? el : null;
    if (stokEl) {
      const top = this.stokBahanTop();
      const chart = echarts.init(stokEl);
      chart.setOption({
        animationDuration: animateChart ? 1200 : 0,
        animationEasing: 'cubicOut',
        tooltip: { trigger: 'axis' },
        grid: { left: 8, right: 16, top: 24, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          data: top.map((d) => d.kode),
          axisLabel: { color: textColor },
          axisLine: { lineStyle: { color: axisColor } },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: textColor },
          splitLine: { lineStyle: { color: axisColor } },
        },
        series: [
          {
            type: 'bar',
            data: top.map((d) => d.stok),
            itemStyle: {
              borderRadius: [6, 6, 0, 0],
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#60a5fa' },
                { offset: 1, color: '#2563eb' },
              ]),
            },
            label: { show: true, position: 'top', color: textColor },
          },
        ],
      });
      this.charts.push(chart);
    }

    const mutasiEl = id === 'chart-mutasi' ? el : null;
    if (mutasiEl) {
      const data = this.mutasi7Hari();
      const chart = echarts.init(mutasiEl);
      chart.setOption({
        animationDuration: animateChart ? 1400 : 0,
        animationEasing: 'cubicOut',
        tooltip: { trigger: 'axis' },
        legend: { top: 0, textStyle: { color: textColor } },
        grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: data.labels,
          axisLabel: { color: textColor },
          axisLine: { lineStyle: { color: axisColor } },
        },
        yAxis: {
          type: 'value',
          minInterval: 1,
          axisLabel: { color: textColor },
          splitLine: { lineStyle: { color: axisColor } },
        },
        series: [
          {
            name: 'Transaksi Masuk',
            type: 'line',
            smooth: true,
            symbolSize: 8,
            data: data.masuk,
            lineStyle: { width: 3, color: '#34d399' },
            itemStyle: { color: '#34d399' },
            areaStyle: { color: 'rgba(52, 211, 153, 0.15)' },
          },
          {
            name: 'Transaksi Keluar',
            type: 'line',
            smooth: true,
            symbolSize: 8,
            data: data.keluar,
            lineStyle: { width: 3, color: '#f87171' },
            itemStyle: { color: '#f87171' },
            areaStyle: { color: 'rgba(248, 113, 113, 0.12)' },
          },
        ],
      });
      this.charts.push(chart);
    }

    const keuanganEl = id === 'chart-keuangan' ? el : null;
    if (keuanganEl) {
      const data = this.keuanganChart();
      const chart = echarts.init(keuanganEl);
      chart.setOption({
        animationDuration: animateChart ? 1200 : 0,
        animationEasing: 'cubicOut',
        tooltip: {
          trigger: 'axis',
          formatter: (params: any) => {
            const lines = params.map(
              (p: any) => `${p.marker} ${p.seriesName}: ${this.formatMoney(p.value, 'IDR')}`,
            );
            return `${params[0].name}<br/>${lines.join('<br/>')}`;
          },
        },
        legend: { top: 0, textStyle: { color: textColor } },
        grid: { left: 8, right: 16, top: 36, bottom: 8, containLabel: true },
        xAxis: {
          type: 'category',
          data: data.labels,
          axisLabel: { color: textColor, hideOverlap: true },
          axisLine: { lineStyle: { color: axisColor } },
        },
        yAxis: {
          type: 'value',
          axisLabel: { color: textColor, formatter: (v: number) => this.formatMoneyShort(v) },
          splitLine: { lineStyle: { color: axisColor } },
        },
        series: [
          {
            name: 'Pendapatan',
            type: 'bar',
            data: data.pendapatan,
            itemStyle: { borderRadius: [5, 5, 0, 0], color: '#34d399' },
          },
          {
            name: 'Pengeluaran Pembelian',
            type: 'bar',
            data: data.pengeluaran,
            itemStyle: { borderRadius: [5, 5, 0, 0], color: '#f87171' },
          },
          {
            name: 'Laba/Rugi',
            type: 'line',
            smooth: true,
            symbolSize: 7,
            data: data.laba,
            lineStyle: { width: 3, color: '#60a5fa' },
            itemStyle: { color: '#60a5fa' },
          },
        ],
      });
      this.charts.push(chart);
    }

    const leadEl = id === 'chart-leadtime' ? el : null;
    if (leadEl) {
      const rows = this.leadRows();
      const chart = echarts.init(leadEl);
      chart.setOption({
        animationDuration: animateChart ? 1200 : 0,
        animationEasing: 'cubicOut',
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: (params: any) => {
            const lines = params
              .filter((p: any) => p.value > 0)
              .map((p: any) => `${p.marker} ${p.seriesName}: ${p.value} hari`);
            const total = params.reduce((s: number, p: any) => s + Number(p.value), 0);
            return `${params[0].name}<br/>${lines.join('<br/>')}<br/><strong>Total: ${total} hari</strong>`;
          },
        },
        legend: { top: 0, textStyle: { color: textColor } },
        grid: { left: 8, right: 24, top: 36, bottom: 8, containLabel: true },
        xAxis: {
          type: 'value',
          name: 'hari',
          nameTextStyle: { color: textColor },
          axisLabel: { color: textColor },
          splitLine: { lineStyle: { color: axisColor } },
        },
        yAxis: {
          type: 'category',
          inverse: true,
          data: rows.map((r) => r.no_order),
          axisLabel: { color: textColor },
          axisLine: { lineStyle: { color: axisColor } },
        },
        series: [
          {
            name: 'Order → Cutting',
            type: 'bar',
            stack: 'lead',
            data: rows.map((r) => r.segOrder),
            itemStyle: { color: '#94a3b8' },
          },
          {
            name: 'Cutting → Produksi',
            type: 'bar',
            stack: 'lead',
            data: rows.map((r) => r.segCutting),
            itemStyle: { color: '#60a5fa' },
          },
          {
            name: 'Produksi → Finishing',
            type: 'bar',
            stack: 'lead',
            data: rows.map((r) => r.segProduksi),
            itemStyle: { color: '#fbbf24' },
          },
          {
            name: 'Finishing → Terkirim',
            type: 'bar',
            stack: 'lead',
            data: rows.map((r) => r.segFinishing),
            itemStyle: { color: '#a78bfa', borderRadius: [0, 5, 5, 0] },
            label: {
              show: true,
              position: 'right',
              color: textColor,
              formatter: (p: any) => `${rows[p.dataIndex].total} hari`,
            },
          },
        ],
      });
      this.charts.push(chart);
    }
  }

  formatMoney(n: number, currency: string): string {
    const num = Number(n).toLocaleString('id-ID', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return currency === 'USD' ? '$ ' + num : 'Rp ' + num;
  }

  formatMoneyShort(n: number): string {
    const abs = Math.abs(n);
    if (abs >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M';
    if (abs >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
    if (abs >= 1e3) return (n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
    return String(n);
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

  movementLabel(m: Movement): string {
    const qty =
      Number(m.qty_masuk) > 0
        ? `+${this.formatNum(m.qty_masuk)}`
        : `-${this.formatNum(m.qty_keluar)}`;
    if (m.jenis === 'bahan') {
      return `${qty} ${m.materials?.satuan ?? ''} ${m.materials?.kode ?? ''} ${m.materials?.nama ?? ''}`.trim();
    }
    const jenisLabel: Record<string, string> = {
      panel: 'Panel',
      wip: 'WIP',
      fg: 'Finish Good',
      sisa: 'Barang Sisa',
    };
    return `${qty} pcs ${jenisLabel[m.jenis] ?? m.jenis} ${m.orders?.no_order ?? ''}`.trim();
  }
}