import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import {
  createClientsServiceMock,
  provideClientsServiceMock,
  testClient,
} from '../../../testing/clients-service.mock';
import { buttonByText, inputByLabel, submit } from '../../../testing/dom';
import {
  type InvoicesServiceMock,
  createInvoicesServiceMock,
  provideInvoicesServiceMock,
  testInvoice,
} from '../../../testing/invoices-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import {
  type ProductsServiceMock,
  createProductsServiceMock,
  provideProductsServiceMock,
  testProduct,
} from '../../../testing/products-service.mock';
import { useLanguage } from '../../../testing/setup';
import type { Invoice } from '../../core/invoices/invoice';
import { PdfService } from '../../core/pdf/pdf.service';
import { InvoiceForm } from './invoice-form';
import { InvoicesPage } from './invoices-page';

const mango = testProduct({ pricePerBox: 24, upc: '612789567096' });
const guava = testProduct({ id: 'guava', ref: '13', description: 'Guava Paste', pricePerBox: 10 });
const lettuce = testProduce({
  id: 'l24',
  code: 'L24',
  name: 'Lettuce Iceberg',
  unit: '24 ct',
  category: 'greens',
  price: 26,
});
const romaine = testProduce({
  id: 'rom',
  name: 'Lettuce Romaine',
  category: 'greens',
  price: null,
});

describe('Invoices', () => {
  let invoices: InvoicesServiceMock;
  let products: ProductsServiceMock;
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  const pdf = {
    invoice: vi.fn(async () => new Blob()),
    invoices: vi.fn(async () => new Blob()),
    download: vi.fn(),
    open: vi.fn(),
  };

  async function open(
    url: string,
    {
      list = [testInvoice()] as Invoice[],
      catalog = [mango, guava],
      role = 'user' as 'admin' | 'user',
    } = {},
  ) {
    invoices = createInvoicesServiceMock(list);
    products = createProductsServiceMock(catalog);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'invoices', component: InvoicesPage },
            { path: 'invoices/new', component: InvoiceForm },
            { path: 'invoices/:id', component: InvoiceForm },
          ],
          withComponentInputBinding(),
        ),
        provideInvoicesServiceMock(invoices),
        provideProductsServiceMock(products),
        provideClientsServiceMock(createClientsServiceMock([testClient()])),
        provideProduceServiceMock(createProduceServiceMock([lettuce, romaine])),
        provideAuthServiceMock(createAuthServiceMock(testUser({ role }))),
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

  async function chooseClient() {
    const client = page.querySelector<HTMLSelectElement>('#invoice-client')!;
    client.value = 'tree';
    client.dispatchEvent(new Event('input'));
    client.dispatchEvent(new Event('change'));
    await settle();
  }

  async function addLine(search: string, boxes: string) {
    const pick = page.querySelector<HTMLInputElement>('#pick-input')!;
    pick.value = search;
    pick.dispatchEvent(new Event('input'));
    await settle();
    page.querySelector<HTMLElement>('[role=option]')!.click();
    await settle();
    const count = page.querySelector<HTMLInputElement>('#add-boxes')!;
    count.value = boxes;
    count.dispatchEvent(new Event('input'));
    await settle();
    buttonByText(page, 'Add').click();
    await settle();
  }

  it('makes an invoice directly: client, products, Net 15, then opens it', async () => {
    await open('/invoices/new');
    expect(page.textContent).toContain('Number 121287. It is assigned when saving.');
    await chooseClient();
    await addLine('mango', '3');
    await addLine('guava', '2');
    expect(page.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(page.textContent).toContain('$92.00');

    submit(page);
    await settle();
    expect(invoices.create).toHaveBeenCalledTimes(1);
    const [data, client] = invoices.create.mock.calls[0];
    expect(client.name).toBe('Tree Logistics');
    expect(data).toEqual(
      expect.objectContaining({ clientId: 'tree', terms: 'Net 15', status: 'open' }),
    );
    expect(data.lines.map((l) => [l.productId, l.boxes, l.pricePerBox])).toEqual([
      ['mango', 3, 24],
      ['guava', 2, 10],
    ]);
    expect(TestBed.inject(Router).url).toBe('/invoices/121287');
  });

  it('shows products already on the invoice as added and does not pick them', async () => {
    await open('/invoices/new');
    await addLine('mango', '3');
    const pick = page.querySelector<HTMLInputElement>('#pick-input')!;
    pick.value = 'mango';
    pick.dispatchEvent(new Event('input'));
    await settle();
    const option = page.querySelector<HTMLElement>('[role=option]')!;
    expect(option.getAttribute('aria-disabled')).toBe('true');
    expect(option.textContent).toContain('Already added');
    option.click();
    pick.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await settle();
    expect(page.querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('mixes Nezka boxes and produce units, with the produce price editable', async () => {
    await open('/invoices/new');
    await chooseClient();
    await addLine('mango', '3');
    page
      .querySelector<HTMLInputElement>('input[name=pick-source][type=radio]:not(:checked)')!
      .click();
    await settle();
    await addLine('l24', '40');
    await addLine('romaine', '10');
    expect(page.textContent).toContain('No list price');
    const price = page.querySelector<HTMLInputElement>(
      'input[aria-label="Price of Lettuce Romaine"]',
    )!;
    price.value = '34';
    price.dispatchEvent(new Event('input'));
    await settle();

    submit(page);
    await settle();
    const [data] = invoices.create.mock.calls[0];
    expect(data.lines.map((l) => [l.kind, l.ref, l.boxes, l.pricePerBox])).toEqual([
      ['product', mango.ref, 3, 24],
      ['produce', 'L24', 40, 26],
      ['produce', '', 10, 34],
    ]);
  });

  it('asks for a client and at least one product', async () => {
    await open('/invoices/new');
    submit(page);
    await settle();
    expect(invoices.create).not.toHaveBeenCalled();
    expect(page.textContent).toContain('Choose a client.');
    expect(page.textContent).toContain('Add at least one product.');
  });

  it('edits the products of an open invoice and the P.O., moving the due date with Net', async () => {
    await open('/invoices/121286');
    const po = inputByLabel(page, 'P.O. No.');
    po.value = '4471';
    po.dispatchEvent(new Event('input'));
    const terms = inputByLabel(page, 'Terms');
    terms.value = 'Net 21';
    terms.dispatchEvent(new Event('input'));
    terms.dispatchEvent(new Event('change', { bubbles: true }));
    const boxes = page.querySelector<HTMLInputElement>('input[aria-label="Boxes of Mango Pulp"]')!;
    boxes.value = '12';
    boxes.dispatchEvent(new Event('input'));
    await settle();
    expect(page.querySelector<HTMLInputElement>('#invoice-due')!.value).toBe('2026-12-28');
    expect(buttonByText(page, 'Download PDF').disabled).toBe(true);
    expect(page.textContent).toContain('Save the changes to download the PDF.');

    submit(page);
    await settle();
    const [id, data, , headerOnly] = invoices.update.mock.calls[0];
    expect(id).toBe('121286');
    expect(headerOnly).toBe(false);
    expect(data).toEqual(
      expect.objectContaining({ poNumber: '4471', terms: 'Net 21', dueDate: '2026-12-28' }),
    );
    expect(data.lines[0].boxes).toBe(12);
  });

  it('keeps the client and products of a paid invoice', async () => {
    await open('/invoices/121286', { list: [testInvoice({ status: 'paid' })] });
    expect(page.textContent).toContain('It is paid: the products cannot change.');
    expect(page.querySelector('#pick-input')).toBeNull();
    expect(page.querySelector<HTMLSelectElement>('#invoice-client')!.disabled).toBe(true);
    expect(
      page.querySelector<HTMLInputElement>('input[aria-label="Boxes of Mango Pulp"]')!.disabled,
    ).toBe(true);
    submit(page);
    await settle();
    expect(invoices.update.mock.calls[0][3]).toBe(true);
  });

  it('makes the PDF in the layout chosen and remembers it for the client', async () => {
    localStorage.removeItem('nezka.pdfLayout.tree');
    await open('/invoices/121286');
    page.querySelector<HTMLInputElement>('input[name=pdf-layout]:not(:checked)')!.click();
    await settle();
    buttonByText(page, 'Download PDF').click();
    await settle();
    expect(pdf.invoice).toHaveBeenCalledWith(expect.objectContaining({ number: '121286' }), 'full');
    expect(localStorage.getItem('nezka.pdfLayout.tree')).toBe('full');
    localStorage.removeItem('nezka.pdfLayout.tree');
  });

  it('does not make up the gross weight from size × pack', async () => {
    await open('/invoices/121286', { catalog: [testProduct()] });
    expect(page.textContent).not.toContain('210.0 lb');
    expect(page.textContent).toContain('1 product has no gross weight per case');
  });

  it('uses the gross weight per case typed on the product, even for older invoices', async () => {
    await open('/invoices/121286', {
      catalog: [testProduct({ boxWeight: 25, boxWeightUnit: 'lb' })],
    });
    expect(page.textContent).toContain('250.0 lb');
    expect(products.watchAll).toHaveBeenCalled();
  });

  it('lets only administrators delete', async () => {
    await open('/invoices/121286');
    expect(() => buttonByText(page, 'Delete invoice')).toThrow();
    TestBed.resetTestingModule();
    await open('/invoices/121286', { role: 'admin' });
    expect(buttonByText(page, 'Delete invoice')).toBeTruthy();
  });

  it('lists invoices with their client and total, and a button for a new one', async () => {
    await open('/invoices');
    expect(page.textContent).toContain('Invoice 121286');
    expect(page.textContent).toContain('Tree Logistics');
    expect(page.textContent).toContain('Open');
    expect(page.querySelector('a[href="/invoices/new"]')).not.toBeNull();
  });

  it('puts the marked invoices into one PDF', async () => {
    const two = [testInvoice(), testInvoice({ id: '121287', number: '121287' })];
    await open('/invoices', { list: two });
    page.querySelector<HTMLInputElement>('input[aria-label="Mark 121287"]')!.click();
    await settle();
    expect(page.textContent).toContain('1 marked');
    buttonByText(page, 'Download as one PDF').click();
    await settle();
    expect(pdf.invoices).toHaveBeenCalledWith(
      [expect.objectContaining({ id: '121287' })],
      'simple',
    );
  });

  it('draws one page of invoices at a time and keeps it in the URL', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      testInvoice({ id: `${121300 + i}`, number: `${121300 + i}` }),
    );
    await open('/invoices?page=2', { list: many });
    expect(page.querySelectorAll('ul.divide-y > li')).toHaveLength(5);
    expect(page.textContent).toContain('26–30 of 30');
    (page.querySelector('[aria-label="Page 1"]') as HTMLButtonElement).click();
    await settle();
    expect(page.querySelectorAll('ul.divide-y > li')).toHaveLength(25);
    expect(TestBed.inject(Router).url).toBe('/invoices');
  });
});
