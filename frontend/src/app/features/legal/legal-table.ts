import { Component, input } from '@angular/core';

export interface LegalRow {
  readonly title: string;
  /** Linha menor abaixo do título. */
  readonly note?: string;
  /** Uma lista de parágrafos para cada coluna depois da primeira. */
  readonly cells: readonly (readonly string[])[];
}

/** Tabela das páginas legais. No celular cada linha vira um cartão. */
@Component({
  selector: 'app-legal-table',
  template: `
    <!-- Papéis explícitos: no celular o CSS troca o display e a tabela perderia a semântica. -->
    <table role="table" [class.technical]="technical()">
      <caption>
        {{
          caption()
        }}
      </caption>
      <thead role="rowgroup">
        <tr role="row">
          @for (column of columns(); track column) {
            <th role="columnheader" scope="col">{{ column }}</th>
          }
        </tr>
      </thead>
      <tbody role="rowgroup">
        @for (row of rows(); track row.title) {
          <tr role="row">
            <th role="rowheader" scope="row">
              <span class="title">{{ row.title }}</span>
              @if (row.note) {
                <span class="note">{{ row.note }}</span>
              }
            </th>
            @for (cell of row.cells; track $index) {
              <td role="cell" [attr.data-label]="columns()[$index + 1]">
                @for (paragraph of cell; track $index) {
                  <p>{{ paragraph }}</p>
                }
              </td>
            }
          </tr>
        }
      </tbody>
    </table>
  `,
  styleUrl: './legal-table.css',
})
export class LegalTable {
  readonly caption = input.required<string>();
  readonly columns = input.required<readonly string[]>();
  readonly rows = input.required<readonly LegalRow[]>();
  /** Títulos das linhas são nomes técnicos: usa a letra de código. */
  readonly technical = input(false);
}
