import { Component, EventEmitter, Output, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { BaseRectButtonComponent } from '@components/base/base-rect-button/base-rect-button.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SNACKBAR_MESSAGES, SNACKBAR_DEFAULT_ACTION } from '@constants/snackbar.constants';
import { openSnackbar } from '@utils/snackbar.util';
import { AuthGoogleService } from '@services/auth-google.service';
import { LoggerService } from '@services/logger.service';
import { MatDialog } from '@angular/material/dialog';
import { DataSyncModalComponent } from '@components/data/data-sync-modal/data-sync-modal.component';
import { firstValueFrom } from 'rxjs';

@Component({
  selector: 'app-sheet-demo',
  standalone: true,
  imports: [
    MatIconModule,
    MatProgressSpinnerModule,
    BaseRectButtonComponent
],
  templateUrl: './sheet-demo.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './sheet-demo.component.scss'
})

export class SheetDemoComponent {
  private _dialog = inject(MatDialog);
  private _snackBar = inject(MatSnackBar);
  private _logger = inject(LoggerService);
  protected authService = inject(AuthGoogleService);

  @Output() public parentReload = new EventEmitter<{ mode?: 'load-only' | 'reload' }>();

  public creatingDemo = signal(false);

  public async createDemoSheet() {
    const canSync = await this.authService.canSync();
    if (!canSync) {
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.LOGIN_TO_LOAD_SAVE, { action: SNACKBAR_DEFAULT_ACTION, duration: 5000 });
      return;
    }

    this.creatingDemo.set(true);

    const dialogRef = this._dialog.open(DataSyncModalComponent, {
      panelClass: 'custom-modalbox',
      data: 'create-demo'
    });

    try {
      const result = await firstValueFrom(dialogRef.afterClosed());
      if (result) {
        // create-demo flow already loaded data in sync modal; only refresh setup state
        this.parentReload.emit({ mode: 'load-only' });
        openSnackbar(this._snackBar, SNACKBAR_MESSAGES.DEMO_SPREADSHEET_CREATED, { action: SNACKBAR_DEFAULT_ACTION, duration: 5000 });
      }
    } catch (error) {
      this._logger.error('Error creating demo spreadsheet', error);
      openSnackbar(this._snackBar, SNACKBAR_MESSAGES.DEMO_SPREADSHEET_ERROR, { action: SNACKBAR_DEFAULT_ACTION, duration: 5000 });
    } finally {
      this.creatingDemo.set(false);
    }
  }
}
