import { Component, EventEmitter, Output, inject, ChangeDetectionStrategy } from '@angular/core';
import { SheetCreateComponent } from './sheet-create/sheet-create.component';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SNACKBAR_MESSAGES } from '@constants/snackbar.constants';
import { openSnackbar } from '@utils/snackbar.util';
import { SpreadsheetService } from '@services/spreadsheet.service';
import type { ISheet } from '@interfaces/sheets/sheet.interface';
import { SheetListComponent } from './sheet-list/sheet-list.component';
import { LoggerService } from '@services/logger.service';
import { BaseRectButtonComponent } from '@components/base/base-rect-button/base-rect-button.component';
import { DataSyncModalComponent } from '@components/data/data-sync-modal/data-sync-modal.component';
import { firstValueFrom } from 'rxjs';
import { createAsyncOperationState } from '@helpers/async-operation-state.helper';

@Component({
  selector: 'app-sheet-link',
  standalone: true,
    imports: [
    BaseRectButtonComponent
],
  templateUrl: './sheet-link.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sheet-link.component.scss'
})
export class SheetLinkComponent {
  private _spreadsheetService = inject(SpreadsheetService);
  private _snackBar = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  private _logger = inject(LoggerService);

  @Output() public parentReload = new EventEmitter<{ mode?: 'load-only' | 'reload' }>();
  public readonly sheetLinkState = createAsyncOperationState();

  public async openCreateSheetDialog() {
    this.sheetLinkState.setLoading();
    try {
      const dialogRef = this.dialog.open(SheetCreateComponent, {
        width: '400px',
        height: '200px',
        panelClass: 'custom-modalbox',
        position: {
          top: '125px' // Adjust this value to position the dialog higher
        }
      });

      const result = await firstValueFrom(dialogRef.afterClosed());
      if (!result?.sheetName) {
        this.sheetLinkState.reset();
        return;
      }

      const syncDialogRef = this.dialog.open(DataSyncModalComponent, {
        panelClass: 'custom-modalbox',
        data: {
          type: 'create-sheet',
          sheetName: result.sheetName
        }
      });

      const syncResult = await firstValueFrom(syncDialogRef.afterClosed());
      if (syncResult) {
        this._logger.info('Sheet created successfully', { sheetName: result.sheetName });
        openSnackbar(this._snackBar, SNACKBAR_MESSAGES.SHEET_CREATED_SUCCESS, { action: 'Close' });
        // create-sheet flow already loaded data in sync modal; only refresh setup state
        this.parentReload.emit({ mode: 'load-only' });
        this.sheetLinkState.setSuccess();
        return;
      }

      this._logger.error('Sheet creation failed', { sheetName: result.sheetName });
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.SHEET_ERROR_CREATING, { action: 'Close' });
      this.sheetLinkState.setError('Create sheet failed');
    } catch (error) {
      this.sheetLinkState.setError('Create sheet failed');
      throw error;
    }
  }

  public async openListSheetsDialog() {
    this.sheetLinkState.setLoading();
    try {
      const dialogRef = this.dialog.open(SheetListComponent, {
        width: '400px',
        height: '400px',
        panelClass: 'custom-modalbox'
      });

      const result = await firstValueFrom(dialogRef.afterClosed());
      if (!result) {
        this.sheetLinkState.reset();
        return;
      }

      // User selected a sheet
      this._logger.info('Selected sheet', { result });

      const sheetData = {
        properties: {
          id: result.id,
          name: result.name
        }
      } as ISheet;

      await this.linkSheet(sheetData);
    } catch (error) {
      this.sheetLinkState.setError('Link sheet failed');
      throw error;
    }
  }

  public async linkSheet(sheet: ISheet): Promise<void> {
    this.sheetLinkState.setLoading();
    const existingSheet = await this._spreadsheetService.findSheet(sheet.properties.id);
    if (existingSheet) {
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.SHEET_ALREADY_LINKED, { action: 'Close' });
      this.sheetLinkState.setSuccess();
      return;
    }

    try {
      await this._spreadsheetService.add({
        id: sheet.properties.id,
        name: sheet.properties.name,
        default: "true",
        size: 0
      });
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.SHEET_LINKED_SUCCESS, { action: 'Close' });
      this.parentReload.emit({ mode: 'reload' });
      this.sheetLinkState.setSuccess();
    } catch (error) {
      this._logger.error('Error linking sheet', { error });
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.SHEET_ERROR_LINKING, { action: 'Close' });
      this.sheetLinkState.setError('Link sheet failed');
    }
  }
}
