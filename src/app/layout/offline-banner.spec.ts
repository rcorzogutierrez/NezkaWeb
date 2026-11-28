import { TestBed } from '@angular/core/testing';
import { useLanguage } from '../../testing/setup';
import { OfflineBanner } from './offline-banner';

describe('OfflineBanner', () => {
  it('shows while the connection is lost', async () => {
    useLanguage('es');
    const fixture = TestBed.createComponent(OfflineBanner);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).not.toContain('Sin conexión');

    window.dispatchEvent(new Event('offline'));
    await fixture.whenStable();
    expect(root.textContent).toContain('Sin conexión a internet');

    window.dispatchEvent(new Event('online'));
    await fixture.whenStable();
    expect(root.textContent).not.toContain('Sin conexión');
  });
});
