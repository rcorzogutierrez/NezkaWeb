import type { Route, Routes } from '@angular/router';
import {
  adminGuard,
  authGuard,
  changePasswordGuard,
  guestGuard,
  noAccessGuard,
  setupGuard,
} from './core/auth/auth.guards';

const clientForm = () => import('./features/clients/client-form').then((m) => m.ClientForm);

const productForm = () => import('./features/products/product-form').then((m) => m.ProductForm);

const produceForm = () => import('./features/produce/produce-form').then((m) => m.ProduceForm);

const invoiceForm = () => import('./features/invoices/invoice-form').then((m) => m.InvoiceForm);

/**
 * Every URL is in English. `title` holds a key under `nav`/`auth` that PageTitleStrategy
 * translates.
 */
const authLayout = () => import('./features/auth/auth-layout').then((m) => m.AuthLayout);

/** A sign-in page inside the split-screen layout. */
function authPage(
  path: string,
  title: string,
  canMatch: Route['canMatch'],
  loadComponent: Route['loadComponent'],
): Route {
  return {
    path,
    canMatch,
    loadComponent: authLayout,
    children: [{ path: '', title, loadComponent }],
  };
}

export const routes: Routes = [
  authPage('login', 'auth.login.title', [guestGuard], () =>
    import('./features/auth/login').then((m) => m.Login),
  ),
  authPage('forgot-password', 'auth.reset.title', [guestGuard], () =>
    import('./features/auth/reset-password').then((m) => m.ResetPassword),
  ),
  authPage('setup', 'auth.setup.title', [guestGuard, setupGuard], () =>
    import('./features/auth/first-admin').then((m) => m.FirstAdmin),
  ),
  authPage('change-password', 'auth.changePassword.title', [changePasswordGuard], () =>
    import('./features/auth/change-password').then((m) => m.ChangePassword),
  ),
  authPage('no-access', 'auth.noAccess.title', [noAccessGuard], () =>
    import('./features/auth/no-access').then((m) => m.NoAccess),
  ),
  {
    path: '',
    canMatch: [authGuard],
    loadComponent: () => import('./layout/shell').then((m) => m.Shell),
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: 'nav.home',
        loadComponent: () => import('./features/home/home-page').then((m) => m.HomePage),
      },
      {
        path: 'clients',
        children: [
          {
            path: '',
            title: 'nav.clients',
            loadComponent: () =>
              import('./features/clients/clients-page').then((m) => m.ClientsPage),
          },
          { path: 'new', title: 'clients.form.newTitle', loadComponent: clientForm },
          {
            path: 'import',
            title: 'clients.import.title',
            loadComponent: () =>
              import('./features/clients/import-clients').then((m) => m.ImportClients),
          },
          { path: ':id', title: 'clients.form.editTitle', loadComponent: clientForm },
        ],
      },
      {
        path: 'products',
        children: [
          {
            path: '',
            title: 'nav.products',
            loadComponent: () =>
              import('./features/products/products-page').then((m) => m.ProductsPage),
          },
          { path: 'new', title: 'products.form.newTitle', loadComponent: productForm },
          {
            path: ':id',
            title: 'products.form.editTitle',
            loadComponent: productForm,
            // Previous / Next opens each product in a new, clean form.
            data: { freshPerParam: true },
          },
        ],
      },
      {
        path: 'invoices',
        children: [
          {
            path: '',
            title: 'nav.invoices',
            loadComponent: () =>
              import('./features/invoices/invoices-page').then((m) => m.InvoicesPage),
          },
          { path: 'new', title: 'invoices.form.newTitle', loadComponent: invoiceForm },
          { path: ':id', title: 'invoices.form.editTitle', loadComponent: invoiceForm },
        ],
      },
      {
        path: 'catalog',
        title: 'nav.catalog',
        loadComponent: () => import('./features/catalog/catalog-page').then((m) => m.CatalogPage),
      },
      {
        path: 'produce',
        children: [
          {
            path: '',
            title: 'nav.producePrices',
            loadComponent: () =>
              import('./features/produce/produce-page').then((m) => m.ProducePage),
          },
          { path: 'new', title: 'produce.form.newTitle', loadComponent: produceForm },
          { path: ':id', title: 'produce.form.editTitle', loadComponent: produceForm },
        ],
      },
      {
        path: 'inventory',
        children: [
          {
            path: '',
            title: 'nav.inventory',
            loadComponent: () =>
              import('./features/inventory/inventory-page').then((m) => m.InventoryPage),
          },
          {
            path: 'receive',
            title: 'inventory.receive',
            loadComponent: () =>
              import('./features/inventory/receive-page').then((m) => m.ReceivePage),
          },
          {
            path: 'import',
            title: 'inventory.importSales',
            loadComponent: () =>
              import('./features/inventory/import-sales-page').then((m) => m.ImportSalesPage),
          },
          {
            path: 'count',
            title: 'inventory.countsTitle',
            loadComponent: () => import('./features/inventory/count-page').then((m) => m.CountPage),
          },
          {
            path: 'counts',
            title: 'inventory.countsTitle',
            loadComponent: () =>
              import('./features/inventory/counts-page').then((m) => m.CountsPage),
          },
          {
            path: 'counts/:day',
            title: 'inventory.countsTitle',
            loadComponent: () =>
              import('./features/inventory/count-review-page').then((m) => m.CountReviewPage),
          },
          {
            path: 'moves',
            title: 'inventory.moves',
            loadComponent: () => import('./features/inventory/moves-page').then((m) => m.MovesPage),
          },
        ],
      },
      {
        path: 'usda-market',
        title: 'nav.usdaMarket',
        loadComponent: () => import('./features/usda/market-page').then((m) => m.MarketPage),
      },
      {
        path: 'price-list',
        title: 'nav.priceList',
        loadComponent: () =>
          import('./features/produce/price-list-page').then((m) => m.PriceListPage),
      },
      {
        path: 'price-history',
        title: 'nav.priceHistory',
        loadComponent: () =>
          import('./features/produce/price-history-page').then((m) => m.PriceHistoryPage),
      },
      {
        path: 'website',
        canMatch: [adminGuard],
        title: 'nav.website',
        loadComponent: () => import('./features/website/website-page').then((m) => m.WebsitePage),
      },
      {
        path: 'users',
        canMatch: [adminGuard],
        children: [
          {
            path: '',
            title: 'nav.users',
            loadComponent: () => import('./features/users/users-page').then((m) => m.UsersPage),
          },
          {
            path: 'new',
            title: 'users.form.title',
            loadComponent: () => import('./features/users/new-user').then((m) => m.NewUser),
          },
        ],
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
