import { Component, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { buttonByText } from '../../testing/dom';
import { useLanguage } from '../../testing/setup';
import { UnsavedChanges } from '../core/session/unsaved-changes.service';
import { PAGE_RELOAD, UPDATE_CHECK_MS, UpdateBanner } from './update-banner';

/** A form whose "unsaved" state the test controls. */
@Component({ selector: 'app-editing', template: '' })
class Editing {
  static readonly dirty = signal(false);
  constructor() {
    inject(UnsavedChanges).watch(() => Editing.dirty());
  }
}

@Component({ imports: [UpdateBanner, Editing], template: '<app-editing /><app-update-banner />' })
class Host {}

describe('UpdateBanner', () => {
  let versionUpdates: Subject<VersionEvent>;
  let unrecoverable: Subject<unknown>;
  let checkForUpdate: ReturnType<typeof vi.fn>;
  let activateUpdate: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;

  function setup(isEnabled = true) {
    versionUpdates = new Subject();
    unrecoverable = new Subject();
    checkForUpdate = vi.fn().mockResolvedValue(false);
    activateUpdate = vi.fn().mockResolvedValue(true);
    reload = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SwUpdate,
          useValue: { isEnabled, versionUpdates, unrecoverable, checkForUpdate, activateUpdate },
        },
        { provide: PAGE_RELOAD, useValue: reload },
      ],
    });
    useLanguage('es');
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture;
  }

  const ready = (): VersionEvent => ({
    type: 'VERSION_READY',
    currentVersion: { hash: 'a' },
    latestVersion: { hash: 'b' },
  });

  beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }));
  afterEach(() => {
    vi.useRealTimers();
    Editing.dirty.set(false);
  });

  it('stays hidden until a new version is ready', async () => {
    const fixture = setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).not.toContain('versión nueva');

    versionUpdates.next(ready());
    await fixture.whenStable();
    expect(root.textContent).toContain('Hay una versión nueva de la app.');
  });

  it('switches to the new version only when asked', async () => {
    const fixture = setup();
    const root = fixture.nativeElement as HTMLElement;
    versionUpdates.next(ready());
    await fixture.whenStable();
    expect(reload).not.toHaveBeenCalled();

    buttonByText(root, 'Actualizar').click();
    await fixture.whenStable();
    expect(activateUpdate).toHaveBeenCalled();
    expect(reload).toHaveBeenCalled();
  });

  it('can be put off', async () => {
    const fixture = setup();
    const root = fixture.nativeElement as HTMLElement;
    versionUpdates.next(ready());
    await fixture.whenStable();

    buttonByText(root, 'Más tarde').click();
    await fixture.whenStable();
    expect(root.textContent).not.toContain('versión nueva');
    expect(reload).not.toHaveBeenCalled();
  });

  it('warns that unsaved changes would be lost', async () => {
    const fixture = setup();
    Editing.dirty.set(true);
    versionUpdates.next(ready());
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Guarda tus cambios antes de actualizar',
    );
  });

  it('looks for new versions every half hour and when the app comes back', () => {
    setup();
    expect(checkForUpdate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(UPDATE_CHECK_MS);
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('reloads when the cached app can no longer run', () => {
    setup();
    unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'test' });
    expect(reload).toHaveBeenCalled();
  });

  it('does nothing where service workers are off (development, tests)', () => {
    setup(false);
    vi.advanceTimersByTime(UPDATE_CHECK_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(checkForUpdate).not.toHaveBeenCalled();
  });
});
