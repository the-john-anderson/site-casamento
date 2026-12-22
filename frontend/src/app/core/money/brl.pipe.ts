import { Pipe, type PipeTransform } from '@angular/core';

import { type Cents, formatBrl } from './money';

/** `{{ item.price | brl }}` mostra `R$ 1.234,56`. */
@Pipe({ name: 'brl' })
export class BrlPipe implements PipeTransform {
  transform(amount: Cents): string {
    return formatBrl(amount);
  }
}
