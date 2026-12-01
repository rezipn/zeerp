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

export const routes: Routes = [
  { path: 'login', component: Login },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'dashboard', component: Dashboard },
      {
        path: 'master/style-bom',
        component: StyleBom,
        canActivate: [roleGuard(['admin'])],
      },
      {
  path: 'master/smv',
  component: Smv,
  canActivate: [roleGuard(['admin', 'produksi'])],
},
      {
        path: 'operasional/order',
        component: Orders,
        canActivate: [roleGuard(['admin', 'gudang', 'produksi'])],
      },
      {
        path: 'operasional/pembelian',
        component: PurchaseOrders,
        canActivate: [roleGuard(['admin', 'gudang'])],
      },
      {
        path: 'operasional/barang-masuk',
        component: GoodsIn,
        canActivate: [roleGuard(['admin', 'gudang'])],
      },
      {
        path: 'operasional/gudang-bahan',
        component: MaterialStock,
        canActivate: [roleGuard(['admin', 'gudang'])],
      },
      {
        path: 'operasional/cutting',
        component: Cutting,
        canActivate: [roleGuard(['admin', 'produksi'])],
      },
      {
        path: 'operasional/produksi',
        component: Production,
        canActivate: [roleGuard(['admin', 'produksi'])],
      },
      {
        path: 'operasional/finishing-qc',
        component: FinishingQc,
        canActivate: [roleGuard(['admin', 'produksi'])],
      },
      {
        path: 'operasional/gudang-fg',
        component: FinishedGoods,
        canActivate: [roleGuard(['admin', 'gudang'])],
      },
      {
        path: 'operasional/barang-sisa',
        component: Leftover,
        canActivate: [roleGuard(['admin', 'gudang'])],
      },
      {
  path: 'operasional/invoice',
  component: Invoices,
  canActivate: [roleGuard(['admin', 'gudang'])],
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