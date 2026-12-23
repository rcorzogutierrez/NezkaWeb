import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EmptyState } from './empty-state';
import { ListSkeleton } from './list-skeleton';

@Component({
  imports: [EmptyState, ListSkeleton],
  template: `
    <app-empty-state id="first" heading="No prices yet" body="Price the items first.">
      <svg icon id="first-icon" aria-hidden="true"></svg>
      <a actions href="/produce">Go to Prices</a>
    </app-empty-state>
    <app-empty-state id="none" kind="no-match" heading="Nothing matches" />
    <app-list-skeleton label="Loading invoices…" [rows]="3" [check]="true" />
  `,
})
class Host {}

describe('EmptyState and ListSkeleton', () => {
  let root: HTMLElement;

  beforeEach(async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    root = fixture.nativeElement as HTMLElement;
  });

  it('shows the heading, the line on what to do, its icon and its action when nothing exists yet', () => {
    const first = root.querySelector('#first')!;
    expect(first.querySelector('h2')?.textContent?.trim()).toBe('No prices yet');
    expect(first.textContent).toContain('Price the items first.');
    expect(first.querySelector('#first-icon')).not.toBeNull();
    expect(first.querySelector('a')?.textContent).toBe('Go to Prices');
    expect(first.querySelector('[role=status]')).toBeNull();
  });

  it('announces a search with no matches, with its own icon and no line under the heading', () => {
    const none = root.querySelector('#none')!;
    expect(none.querySelector('[role=status]')).not.toBeNull();
    expect(none.querySelector('svg')).not.toBeNull();
    expect(none.querySelector('p')).toBeNull();
  });

  it('draws the rows hidden from screen readers and announces what is loading once', () => {
    const skeleton = root.querySelector('app-list-skeleton')!;
    expect(skeleton.getAttribute('aria-busy')).toBe('true');
    expect(skeleton.querySelectorAll('li')).toHaveLength(3);
    expect(skeleton.querySelector('[aria-hidden=true] ul')).not.toBeNull();
    const status = skeleton.querySelectorAll('[role=status]');
    expect(status).toHaveLength(1);
    expect(status[0].textContent?.trim()).toBe('Loading invoices…');
  });
});
