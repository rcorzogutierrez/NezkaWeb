import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { buttonByText, inputByLabel, submit } from '../../../testing/dom';
import {
  type InvoicesServiceMock,
  createInvoicesServiceMock,
  provideInvoicesServiceMock,
  testInvoice,
} from '../../../testing/invoices-service.mock';
import {
  type ProductsServiceMock,
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
import { InvoiceForm } from './invoice-form';
import { InvoicesPage } from './invoices-page';

describe('Invoices', () => {
  let invoices: InvoicesServiceMock;
  let products: ProductsServiceMock;
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  const pdf = {
    invoice: vi.fn(async () => new Blob()),
    download: vi.fn(),
    open: vi.fn(),
  };

  async function open(
    url: string,
    list = [testInvoice({ estimateId: 'e1' })],
    catalog = [testProduct()],
  ) {
    invoices = createInvoicesServiceMock(list);
    products = createProductsServiceMock(catalog);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'invoices', component: InvoicesPage },
            { path: 'invoices/:id', component: InvoiceForm },
            { path: 'estimates/:id', children: [] },
          ],
          withComponentInputBinding(),
        ),
        provideInvoicesServiceMock(invoices),
        provideProductsServiceMock(products),
        provideAuthServiceMock(createAuthServiceMock(testUser())),
        { provide: PdfService, useValue: pdf },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function settle() {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
      await harness.fixture.whenStable();
    }
  }

  it('shows the net weight in kilos and pounds, and no gross weight without one typed', async () => {
    // Mango Pulp: 14 OZ × 24 × 10 cases = 210 lb of contents.
    await open('/invoices/121286');
    expect(page.textContent).toContain('95.3 kg');
    expect(page.textContent).toContain('210.0 lb');
    expect(page.textContent).toContain('1 product has no gross weight');
  });

  it('uses the gross weight per case typed on the product, even for older invoices', async () => {
    await open('/invoices/121286', undefined, [
      testProduct({ boxWeight: 25, boxWeightUnit: 'lb' }),
    ]);
    expect(page.textContent).toContain('250.0 lb');
    expect(page.textContent).toContain('210.0 lb');
    expect(page.textContent).not.toContain('no gross weight');
    expect(products.watchAll).toHaveBeenCalled();
  });

  it('lists invoices with their client and total', async () => {
    await open('/invoices');
    expect(page.textContent).toContain('Invoice 121286');
    expect(page.textContent).toContain('Tree Logistics');
    expect(page.textContent).toContain('Open');
  });

  it('draws one page of invoices at a time and keeps it in the URL', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      testInvoice({ id: `${121300 + i}`, number: `${121300 + i}` }),
    );
    await open('/invoices?page=2', many);
    expect(page.querySelectorAll('ul.divide-y > li')).toHaveLength(5);
    expect(page.textContent).toContain('26–30 of 30');
    (page.querySelector('[aria-label="Page 1"]') as HTMLButtonElement).click();
    await settle();
    expect(page.querySelectorAll('ul.divide-y > li')).toHaveLength(25);
    expect(TestBed.inject(Router).url).toBe('/invoices');
  });

  it('saves the P.O. and moves the due date with Net terms', async () => {
    await open('/invoices/121286');
    expect(page.textContent).toContain('PF-2026-1028');
    const po = inputByLabel(page, 'P.O. No.');
    po.value = '4471';
    po.dispatchEvent(new Event('input'));
    const terms = inputByLabel(page, 'Terms');
    terms.value = 'Net 21';
    terms.dispatchEvent(new Event('input'));
    terms.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(page.querySelector<HTMLInputElement>('#invoice-due')!.value).toBe('2026-12-28');
    expect(buttonByText(page, 'Download PDF').disabled).toBe(true);

    submit(page);
    await settle();
    expect(invoices.update).toHaveBeenCalledWith(
      '121286',
      expect.objectContaining({ poNumber: '4471', terms: 'Net 21', dueDate: '2026-12-28' }),
    );
    buttonByText(page, 'Download PDF').click();
    await settle();
    expect(pdf.invoice).toHaveBeenCalledWith(
      expect.objectContaining({ number: '121286', poNumber: '4471' }),
      'simple',
    );
  });
});
