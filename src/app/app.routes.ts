import { Routes } from '@angular/router';
import { Login } from './login/login';
import { Dashboard } from './dashboard/dashboard';
import { Shell } from './shell/shell';
import { authGuard } from './auth-guard';
import { roleGuard } from './role-guard';
import { StyleBom } from './style-bom/style-bom';
import { Orders } from './orders/orders';
import { GoodsIn } from './goods-in/goods-in';
import { MaterialStock } from './material-stock/material-stock';
import { Cutting } from './cutting/cutting';
import { Production } from './production/production';
import { FinishingQc } from './finishing-qc/finishing-qc';
import { FinishedGoods } from './finished-goods/finished-goods';
import { Leftover } from './leftover/leftover';
import { UserManagement } from './user-management/user-management';
import { PurchaseOrders } from './purchase-orders/purchase-orders';
import { Smv } from './smv/smv';
import { Invoices } from './invoices/invoices';
import { Panduan } from './panduan/panduan';
import { Traceability } from './traceability/traceability';
import { ProductionHourly } from './production-hourly/production-hourly';

export const routes: Routes = [
  { path: 'login', component: Login },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'dashboard', component: Dashboard },
      { path: 'panduan', component: Panduan },
      {
        path: 'master/style-bom',
        component: StyleBom,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser'])],
      },
      {
        path: 'master/smv',
        component: Smv,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'produksi'])],
      },
      {
        path: 'operasional/order',
        component: Orders,
        canActivate: [
          roleGuard(['admin', 'manager', 'merchandiser', 'warehouse', 'fg', 'cutting', 'produksi', 'qc']),
        ],
      },
      {
        path: 'operasional/pembelian',
        component: PurchaseOrders,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'warehouse'])],
      },
      {
        path: 'operasional/barang-masuk',
        component: GoodsIn,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'warehouse'])],
      },
      {
        path: 'operasional/gudang-bahan',
        component: MaterialStock,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'warehouse'])],
      },
      {
        path: 'operasional/cutting',
        component: Cutting,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'cutting'])],
      },
      {
        path: 'operasional/produksi',
        component: Production,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'produksi'])],
      },
      {
  path: 'operasional/produksi-per-jam',
  component: ProductionHourly,
  canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'produksi', 'qc'])],
},
      {
        path: 'operasional/finishing-qc',
        component: FinishingQc,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'qc'])],
      },
      {
        path: 'operasional/gudang-fg',
        component: FinishedGoods,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'fg'])],
      },
      {
        path: 'operasional/barang-sisa',
        component: Leftover,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'qc', 'fg'])],
      },
      {
        path: 'operasional/invoice',
        component: Invoices,
        canActivate: [roleGuard(['admin', 'manager', 'merchandiser', 'fg'])],
      },
      {
  path: 'operasional/traceability',
  component: Traceability,
  canActivate: [
    roleGuard(['admin', 'manager', 'merchandiser', 'warehouse', 'fg', 'cutting', 'produksi', 'qc']),
  ],
},
      {
        path: 'admin/users',
        component: UserManagement,
        canActivate: [roleGuard(['admin'])],
      },
    ],
  },
  { path: '**', redirectTo: 'dashboard' },
];