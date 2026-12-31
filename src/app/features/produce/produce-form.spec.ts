import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import {
  createAuthServiceMock,
  provideAuthServiceMock,
  testUser,
} from '../../../testing/auth-service.mock';
import { submit, type } from '../../../testing/dom';
import {
  type ProduceServiceMock,
  createProduceServiceMock,
  provideProduceServiceMock,
  testProduce,
} from '../../../testing/produce-service.mock';
import { useLanguage } from '../../../testing/setup';
import { ProduceForm } from './produce-form';

describe('ProduceForm', () => {
  let produce: ProduceServiceMock;
  let harness: RouterTestingHarness;
  let page: HTMLElement;

  async function open(url: string, role: 'admin' | 'user' = 'user') {
    produce = createProduceServiceMock([testProduce()]);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'produce/new', component: ProduceForm },
            { path: 'produce/:id', component: ProduceForm },
            { path: 'produce', children: [] },
            { path: 'inventory', children: [] },
          ],
          withComponentInputBinding(),
        ),
        provideProduceServiceMock(produce),
        provideAuthServiceMock(createAuthServiceMock(testUser({ role }))),
      ],
    });
    useLanguage('en');
    harness = await RouterTestingHarness.create(url);
    await harness.fixture.whenStable();
    page = harness.routeNativeElement as HTMLElement;
  }

  async function send() {
    submit(page);
    await harness.fixture.whenStable();
  }

  it('creates an item without a price and goes back to the prices', async () => {
    await open('/produce/new');
    type(page, 'Name', 'Avocado Hass #1');
    type(page, 'Pack', '60 ct');
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      undefined,
      {
        code: '',
        name: 'Avocado Hass #1',
        note: '',
        brands: [],
        internalNote: '',
        unit: '60 ct',
        category: 'fruits',
        price: null,
        active: true,
      },
      undefined,
    );
    expect(TestBed.inject(Router).url).toBe('/produce');
  });

  it('edits the price of an item', async () => {
    await open('/produce/leek');
    expect(page.querySelector('h1')?.textContent).toContain('Leek · case');
    type(page, 'Price (USD)', '34.50');
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      'leek',
      expect.objectContaining({ price: 34.5, category: 'vegetables' }),
      expect.objectContaining({ id: 'leek' }),
    );
  });

  it('keeps an internal note and goes back to Inventory when opened from there', async () => {
    await open('/produce/leek?from=inventory');
    expect(page.textContent).toContain('Back to inventory');
    const note = page.querySelector('#produce-internal-note') as HTMLTextAreaElement;
    note.value = '  Comes from Salinas.  \nAsk Coastline. ';
    note.dispatchEvent(new Event('input', { bubbles: true }));
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      'leek',
      expect.objectContaining({ internalNote: '  Comes from Salinas.  \nAsk Coastline. ' }),
      expect.objectContaining({ id: 'leek' }),
    );
    expect(TestBed.inject(Router).url).toBe('/inventory');
  });

  it('refuses a price that is not a number', async () => {
    await open('/produce/leek');
    type(page, 'Price (USD)', 'cheap');
    await send();
    expect(produce.save).not.toHaveBeenCalled();
  });

  it('lets only administrators delete', async () => {
    await open('/produce/leek');
    expect(page.querySelector('.btn-danger-ghost')).toBeNull();
    TestBed.resetTestingModule();
    await open('/produce/leek', 'admin');
    expect(page.querySelector('.btn-danger-ghost')?.textContent).toContain('Delete');
  });
});
