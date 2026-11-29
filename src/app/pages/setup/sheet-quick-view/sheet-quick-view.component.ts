import type { OnInit } from '@angular/core';
import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { NumberHelper } from '@helpers/number.helper';
import type { ISpreadsheet } from '@interfaces/sheets/spreadsheet.interface';
import { MatCard, MatCardHeader, MatCardContent } from '@angular/material/card';
import { MatIcon } from '@angular/material/icon';
import { TruncatePipe } from "@pipes/truncate.pipe";
import { SheetSourceLabelPipe } from '@pipes/sheet-source-label.pipe';

@Component({
    selector: 'app-sheet-quick-view',
    templateUrl: './sheet-quick-view.component.html',
    styleUrls: ['./sheet-quick-view.component.scss'],
    standalone: true,
    changeDetection: ChangeDetectionStrategy.Eager,
    imports: [MatCard, MatCardHeader, MatIcon, MatCardContent, TruncatePipe, SheetSourceLabelPipe]
})
export class SheetQuickViewComponent implements OnInit {
  @Input() public spreadsheet!: ISpreadsheet;
  public size: string | undefined;
  public ngOnInit() {
    this.size = NumberHelper.getDataSize(this.spreadsheet.size);
  }
}
