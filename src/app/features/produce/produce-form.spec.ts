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

  async function open(url: string, role: 'admin' | 'user' = 'user', item = testProduce()) {
    produce = createProduceServiceMock([item]);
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
        palletBase: null,
        brandBases: {},
        brandNotes: {},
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

  it('keeps a pallet base for the item, or one per brand', async () => {
    await open('/produce/leek');
    type(page, 'Pallet base', '10');
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      'leek',
      expect.objectContaining({ palletBase: 10, brandBases: {} }),
      expect.objectContaining({ id: 'leek' }),
    );
  });

  it('asks a base per brand when the item has brands, starting from the item base', async () => {
    await open(
      '/produce/leek',
      'user',
      testProduce({ brands: ['Queen Victoria', 'Nova Fresh'], palletBase: 8 }),
    );
    const row = [...page.querySelectorAll('li')].find(
      (l) => l.textContent?.includes('Queen Victoria') && l.querySelector('[inputmode=numeric]'),
    );
    const input = row!.querySelector('input')!;
    expect(input.getAttribute('aria-invalid')).toBeNull();
    input.value = '12';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      'leek',
      expect.objectContaining({
        palletBase: null,
        brandBases: { 'Queen Victoria': 12, 'Nova Fresh': 8 },
      }),
      expect.objectContaining({ id: 'leek' }),
    );
  });

  it('asks the note for the list per brand, starting from the item note', async () => {
    await open(
      '/produce/leek',
      'user',
      testProduce({
        name: 'Lettuce Iceberg',
        note: 'California',
        brands: ['Queen Victoria', 'American Classic'],
      }),
    );
    expect(page.querySelector('legend')?.textContent).toContain('Note on the list');
    const inputs = [...page.querySelectorAll<HTMLInputElement>('app-brand-notes-input input')];
    expect(inputs.map((i) => i.value)).toEqual(['California', 'California']);
    inputs[1].value = ' Canada ';
    inputs[1].dispatchEvent(new Event('input', { bubbles: true }));
    await harness.fixture.whenStable();
    expect(page.textContent).toContain('“Lettuce Iceberg (California / Canada)”');
    await send();
    expect(produce.save).toHaveBeenCalledWith(
      'leek',
      expect.objectContaining({
        note: 'California / Canada',
        brandNotes: { 'Queen Victoria': 'California', 'American Classic': 'Canada' },
      }),
      expect.objectContaining({ id: 'leek' }),
    );
  });

  it('refuses a pallet base that is not a whole number', async () => {
    await open('/produce/leek');
    type(page, 'Pallet base', '2.5');
    await send();
    expect(produce.save).not.toHaveBeenCalled();
    expect(page.textContent).toContain('Type a whole number from 1 to 999');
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
