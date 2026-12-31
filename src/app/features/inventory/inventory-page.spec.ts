import {
  createPhysicalCountServiceMock,
  providePhysicalCountServiceMock,
  testCount,
} from '../../../testing/physical-count-service.mock';
import { todayIso } from '../../core/estimates/estimate';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { vi } from 'vitest';
import { buttonByText } from '../../../testing/dom';
import {
  type InventoryServiceMock,
  createInventoryServiceMock,
  provideInventoryServiceMock,
  testMove,
  testStock,
} from '../../../testing/inventory-service.mock';
import {
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { PdfService } from '../../core/pdf/pdf.service';
import { InventoryPage } from './inventory-page';

describe('InventoryPage', () => {
  let harness: RouterTestingHarness;
  let page: HTMLElement;
  let inventory: InventoryServiceMock;
  const pdf = {
    stockList: vi.fn(async () => new Blob(['%PDF'])),
    download: vi.fn(),
    open: vi.fn(),
  };

  async function open() {
    inventory = createInventoryServiceMock(
      [
        testStock({ id: 'mango', qty: 0, min: 6 }),
        testStock({ id: 'banana', qty: 6, min: 15 }),
        testStock({ id: 'leek', qty: 7 }),
      ],
      [testMove({ produceId: 'banana', name: 'Banana', qty: 20, after: 26 })],
    );
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'inventory', component: InventoryPage }]),
        provideProduceServiceMock(
          createProduceServiceMock([
            testProduce(),
            testProduce({ id: 'mango', name: 'Mango Tommy', unit: '9 ct', category: 'fruits' }),
            testProduce({
              id: 'banana',
              name: 'Banana',
              unit: '40 lbs',
              category: 'fruits',
              internalNote: 'Ask Coastline first.',
            }),
            testProduce({ id: 'celery', name: 'Celery', unit: '', category: 'vegetables' }),
          ]),
        ),
        provideInventoryServiceMock(inventory),
        providePhysicalCountServiceMock(
          createPhysicalCountServiceMock([testCount({ day: todayIso(), status: 'adjusted' })]),
        ),
        { provide: PdfService, useValue: pdf },
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create('/inventory');
    await settle();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function settle() {
    harness.detectChanges();
    await harness.fixture.whenStable();
  }

  const names = () =>
    [...page.querySelectorAll('tbody th[scope="row"] div > button')].map((b) =>
      b.textContent?.trim().split(/\s+/).slice(0, 2).join(' '),
    );

  it('shows the boxes of each item, what is missing first, with counts', async () => {
    await open();
    expect(names()).toEqual(['Mango Tommy', 'Banana 40', 'Leek case', 'Celery']);
    expect(page.textContent).toContain('Low stock');
    expect(page.textContent).toContain('Items in stock: 2');
    expect(buttonByText(page, 'Low stock 1')).toBeTruthy();
    expect(buttonByText(page, 'Out 1')).toBeTruthy();
    expect(page.textContent).toContain('Not tracked');
  });

  it('filters what is out', async () => {
    await open();
    (page.querySelector('[aria-pressed]') as HTMLButtonElement).click();
    await settle();
    expect(names()).toEqual(['Banana 40']);
    buttonByText(page, 'Out 1').click();
    await settle();
    expect(names()).toEqual(['Mango Tommy']);
  });

  it('opens an item to set its minimum and record a loss', async () => {
    await open();
    (page.querySelector('[aria-label="See stock of Banana 40 lbs"]') as HTMLElement).click();
    await settle();
    const dialog = document.querySelector('dialog') as HTMLElement;
    expect(dialog.textContent).toContain('Banana');
    expect(dialog.textContent).toContain('Ask Coastline first.');
    const edit = [...dialog.querySelectorAll('a')].find((l) =>
      l.textContent?.includes('Edit name, note and brands'),
    )!;
    expect(edit.getAttribute('href')).toBe('/produce/banana?from=inventory');
    await vi.waitFor(() => expect(inventory.movesOf).toHaveBeenCalledWith('banana'));

    const min = dialog.querySelector('#stock-min') as HTMLInputElement;
    min.value = '10';
    min.dispatchEvent(new Event('input'));
    await settle();
    (min.form?.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    await vi.waitFor(() =>
      expect(inventory.setMin).toHaveBeenCalledWith(expect.objectContaining({ id: 'banana' }), 10),
    );

    const boxes = dialog.querySelector('input[aria-label="Cases going out"]') as HTMLInputElement;
    boxes.value = '2';
    boxes.dispatchEvent(new Event('input'));
    await settle();
    buttonByText(dialog, 'Save: 4 left').click();
    await vi.waitFor(() =>
      expect(inventory.adjust).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'banana' }),
        'loss',
        -2,
        '',
      ),
    );
  });

  it('shares the PDF of what is on screen, every page of it', async () => {
    await open();
    pdf.stockList.mockClear();
    pdf.download.mockClear();
    buttonByText(page, 'Out 1').click();
    await settle();
    expect(page.textContent).toContain('What you see: 1 item');
    buttonByText(page, 'Share').click();
    await vi.waitFor(() => expect(pdf.download).toHaveBeenCalled());
    const input = (pdf.stockList.mock.lastCall as unknown[] | undefined)?.[0] as {
      rows: { item: { name: string } }[];
      scope: string;
    };
    expect(input.rows.map((r) => r.item.name)).toEqual(['Mango Tommy']);
    expect(input.scope).toBe('Out of stock');
    await settle();
    expect(page.textContent).toContain('Open WhatsApp');
  });

  it('opens the PDF in a new tab to print it', async () => {
    await open();
    pdf.open.mockClear();
    const tab = { close: vi.fn() } as unknown as Window;
    const spy = vi.spyOn(window, 'open').mockReturnValue(tab);
    buttonByText(page, 'Print / PDF').click();
    await vi.waitFor(() => expect(pdf.open).toHaveBeenCalledWith(expect.any(File), tab));
    expect((pdf.stockList.mock.lastCall as unknown[] | undefined)?.[0]).toMatchObject({
      scope: '',
      rows: expect.arrayContaining([expect.anything()]),
    });
    spy.mockRestore();
  });
});
