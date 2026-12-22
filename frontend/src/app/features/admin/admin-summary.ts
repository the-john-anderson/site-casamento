import { Component, computed, inject } from '@angular/core';

import { BrlPipe } from '../../core/money/brl.pipe';
import { Button, Icon } from '../../shared';
import { AdminProblem } from './admin-problem';
import { AdminSummaryState } from './admin-summary-state';

@Component({
  selector: 'app-admin-summary',
  imports: [AdminProblem, BrlPipe, Button, Icon],
  templateUrl: './admin-summary.html',
  styleUrl: './admin-summary.css',
})
export class AdminSummaryView {
  protected readonly state = inject(AdminSummaryState);

  protected readonly rows = computed(() => {
    const items = this.state.summary()?.items ?? [];
    const largest = Math.max(1, ...items.map(({ total }) => total));
    return items
      .map((item) => ({ ...item, share: item.total / largest }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'pt-BR'));
  });
}
