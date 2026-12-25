import { type ActivatedRouteSnapshot } from '@angular/router';

import { AISLE_PREFIX } from '../../core/stage/section-scroller';
import { isSection } from '../../core/stage/stage';

/** Para onde o link leva: `#secao-faxina` ganha de `/lojinha`. `null` é a página do começo. */
export function linkedSection({ data, fragment }: ActivatedRouteSnapshot): string | null {
  if (isSection(fragment) || fragment?.startsWith(AISLE_PREFIX)) {
    return fragment;
  }
  const section: unknown = data['section'];
  return isSection(section) ? section : null;
}
