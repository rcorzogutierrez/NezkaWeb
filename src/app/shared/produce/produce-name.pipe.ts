import { Pipe, type PipeTransform } from '@angular/core';
import { produceName } from '../../core/produce/produce';

/** `{{ item | produceName }}`: "Lettuce Iceberg (California)", the name with its note. */
@Pipe({ name: 'produceName' })
export class ProduceNamePipe implements PipeTransform {
  transform(item: { readonly name: string; readonly note?: string }): string {
    return produceName(item);
  }
}
