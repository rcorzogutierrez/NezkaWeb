import { TestBed } from '@angular/core/testing';
import {
  createClientsServiceMock,
  provideClientsServiceMock,
  testClient,
} from '../../../testing/clients-service.mock';
import { testInvoice } from '../../../testing/invoices-service.mock';
import {
  createProductsServiceMock,
  provideProductsServiceMock,
} from '../../../testing/products-service.mock';
import { PdfService } from './pdf.service';

describe('PdfService invoices', () => {
  let clients: ReturnType<typeof createClientsServiceMock>;

  beforeEach(() => {
    clients = createClientsServiceMock([testClient({ id: 'tree', address: '1 Main St' })]);
    TestBed.configureTestingModule({
      providers: [
        provideClientsServiceMock(clients),
        provideProductsServiceMock(createProductsServiceMock()),
      ],
    });
  });

  it('fails when the client cannot be read, instead of printing it without its address', async () => {
    clients.get.mockRejectedValueOnce(new Error('unavailable'));
    const pdf = TestBed.inject(PdfService);
    await expect(pdf.invoice(testInvoice({ clientId: 'tree' }), 'simple')).rejects.toThrow(
      'unavailable',
    );
  });

  it('still prints the invoice of a client that no longer exists', async () => {
    const pdf = TestBed.inject(PdfService);
    const blob = await pdf.invoice(testInvoice({ clientId: 'gone' }), 'simple');
    expect(blob.size).toBeGreaterThan(0);
  });
});
