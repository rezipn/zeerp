[README.md](https://github.com/user-attachments/files/35734717/README.md)
# zeerp — ERP Garment Berbasis Web

![Angular](https://img.shields.io/badge/Angular-Standalone%20Components-dd0031?logo=angular)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL%20%2B%20Auth-3ecf8e?logo=supabase)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript)
![Live Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-222222?logo=github)

ERP garment berbasis web untuk **PT Jumpwin Sports Indonesia** — mengelola alur produksi dari order, pembelian (PO), barang masuk, gudang bahan per rak, cutting per bagian panel, produksi, finishing & QC, gudang finish good, surat jalan, sampai invoice dan traceability. Dibangun dengan Angular + Supabase, dengan ledger mutasi stok sebagai sumber kebenaran (stok tidak pernah diketik langsung, selalu dihitung dari mutasi), hak akses 9 role per bagian yang ditegakkan sampai level database (Row Level Security).

![Demo zeerp](docs/demo.gif)

## 🔗 Live Demo

**https://rezipn.github.io/zeerp/**

Akun demo tersedia untuk keperluan portofolio — silakan hubungi saya untuk akses.

## ✨ Fitur

| Modul | Keterangan | Status |
| --- | --- | --- |
| 🔐 Login & Auth | Supabase Auth + route guard, login animasi interaktif (Anime.js) | ✅ |
| 📋 Master Data — Style & BOM | Style, bahan, resep bahan per pcs (BOM), edit & nonaktifkan bahan | ✅ |
| ⏱️ Master SMV | Operasi jahit per style + kalkulator kapasitas (target, operator, biaya per menit) | ✅ |
| 🧾 Order & Style | Order per buyer & style, qty, rincian ukuran, harga per pcs, nilai order | ✅ |
| 🛒 Pembelian (PO) | Purchase Order ala ECOUNT: supplier, IDR/USD, pajak lengkap (PPN, PPh 22 Impor, Bea Masuk, PPh 23, PPh 4(2)), edit/salin/hapus, cetak PO | ✅ |
| 📦 Barang Masuk | Penerimaan bahan dari supplier per gudang & rak + nomor lot, stok bertambah otomatis via ledger | ✅ |
| 🏭 Gudang Bahan | Stok per bahan & per rak dari ledger mutasi + kartu stok per bahan | ✅ |
| ✂️ Cutting | Bahan terpakai per rak & lot, hasil panel per bagian (tangan kanan/kiri, dst.), sisa bahan kembali ke rak | ✅ |
| 🧵 Produksi | Hasil sewing per bagian panel (dibatasi bagian paling sedikit), panel & aksesoris terpotong otomatis dari BOM, masuk WIP | ✅ |
| ✅ Finishing & QC | Hasil QC lulus/repair/reject — lulus ke Gudang FG, reject ke Barang Sisa | ✅ |
| 📦 Gudang FG & Surat Jalan | Stok finish good siap kirim, pengiriman per order dengan rincian size, cetak Surat Jalan | ✅ |
| ♻️ Barang Sisa | Stok reject per order + pengeluaran (jual/pakai ulang/buang) | ✅ |
| 💰 Invoice | Invoice per pengiriman (mengikuti SJ), pajak lengkap, ringkasan nilai order & sisa tagihan, cetak invoice | ✅ |
| 🔎 Traceability | Jejak order end-to-end + telusur lot bahan (penerimaan → pemakaian → pengiriman), cetak laporan | ✅ |
| 📊 Dashboard | KPI operasional + keuangan per periode (7 hari–5 tahun), laba/rugi, lead time per order, chart ECharts | ✅ |
| 📖 Panduan | Flowchart alur kerja interaktif (zoom), tabel hak akses, cara pakai per menu sesuai role | ✅ |
| ⌘K Pencarian Cepat | Command palette ke semua halaman | ✅ |
| 👥 Role Pengguna | 10 role per bagian — menu terfilter & RLS per role sampai level database | ✅ |

## 👥 Role Pengguna

| Role | Hak Akses |
| --- | --- |
| Admin (IT) | Semua menu + Kelola User |
| Manager | Semua menu read-only + keuangan dashboard |
| Merchandiser / PPIC | Semua menu read-only untuk pantau progres, bisa buat & edit Order & Style, cetak Surat Jalan, bikin Invoice |
| Warehouse (Bahan) | Pembelian, Barang Masuk, Gudang Bahan |
| Gudang FG | Gudang FG & Surat Jalan, Barang Sisa, Invoice |
| Cutting | Cutting |
| Produksi | Produksi, SMV (lihat) |
| QC | Finishing & QC, Barang Sisa |
| Viewer | Dashboard saja (default akun baru) |

## 🖼️ Screenshot

### Style & BOM — Master Data

![Style & BOM](docs/screenshots/style-bom.png)

### Barang Masuk — Penerimaan Bahan

![Barang Masuk](docs/screenshots/barang-masuk.png)

### Gudang Bahan — Stok & Kartu Stok

![Gudang Bahan](docs/screenshots/gudang-bahan.png)

### Cutting — Pemotongan Bahan

![Cutting](docs/screenshots/cutting.png)

## 🛠️ Tech Stack

- **Frontend:** Angular (Standalone Components, Signals, Reactive Forms), SCSS, Anime.js, Lottie, ECharts
- **Backend:** Supabase (PostgreSQL, Auth, Row Level Security, REST API)
- **Deploy:** GitHub Pages (auto-deploy via GitHub Actions)
- **Desain:** Liquid Glass dark UI, font Poppins

## 🧭 Roadmap

- [x] **Tahap 0** — Fondasi: login, auth guard, shell sidebar
- [x] **Tahap 1** — Master Data: Style & BOM, SMV
- [x] **Tahap 2** — Order, Pembelian (PO), Barang Masuk, Gudang Bahan per rak (ledger stok)
- [x] **Tahap 3** — Cutting per bagian + Produksi (panel & WIP di ledger)
- [x] **Tahap 4** — Finishing & QC, Gudang FG, Surat Jalan, Barang Sisa
- [x] **Tahap 5** — Invoice, Dashboard keuangan, Traceability, Panduan, 9 role pengguna, pencarian ⌘K, mobile pass

## ▶️ Menjalankan Lokal

```bash
npm install
ng serve
```

Lalu buka `http://localhost:4200`. Konfigurasi Supabase ada di `src/app/supabase.ts`.

---

Dibuat oleh [Rezi Palifta Nadaredo](https://github.com/rezipn) — IT Inventory Staff, PT Jumpwin Sports Indonesia.
