import { type ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';

/**
 * Like Angular's default, except routes marked `data: { freshPerParam: true }` get a new
 * component when their path parameters change. The product form relies on it: going to the
 * next product starts from a clean form (photo, warnings and "changed" state included).
 */
export class AppRouteReuseStrategy extends BaseRouteReuseStrategy {
  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {
    if (!super.shouldReuseRoute(future, current)) return false;
    if (!future.data['freshPerParam']) return true;
    const a = future.params;
    const b = current.params;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every((k) => a[k] === b[k]);
  }
}
