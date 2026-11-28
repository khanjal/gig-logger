// Angular imports
import type { ElementRef, OnInit, OnDestroy} from '@angular/core';
import { Component, ViewChild, signal, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

// RxJS imports
import type { Subscription} from 'rxjs';
import { map, timer } from 'rxjs';

// Application-specific imports - Helpers
import { DateHelper } from '@helpers/date.helper';
import { ApiMessageHelper } from '@helpers/api-message.helper';
import type { ApiMessage } from '@helpers/api-message.helper';
import { SheetSerializerHelper } from '@helpers/sheet-serializer.helper';
import { SHEET_CONSTANTS } from '@constants/sheet.constants';
import { SYNC_CLOSE } from '@constants/sync.constants';

// Application-specific imports - Interfaces (type-only)

// Application-specific imports - Services
import { GigWorkflowService } from '@services/gig-workflow.service';
import { SpreadsheetService } from '@services/spreadsheet.service';
import { TimerService } from '@services/timer.service';
import { UnsavedDataService } from '@services/unsaved-data.service';
import { LoggerService } from '@services/logger.service';
import { NgClass } from '@angular/common';
import { BaseRectButtonComponent } from '@components/base/base-rect-button/base-rect-button.component';
import type { ISpreadsheet } from '@interfaces/sheets/spreadsheet.interface';
import type { ISheet } from '@interfaces/sheets/sheet.interface';
import type { ISheetSavePayload } from '@interfaces/sheets/sheet-save-payload.interface';
import type { ISheetProperties } from '@interfaces/sheets/sheet-properties.interface';

// Define types for better type safety
type SyncType = 'save' | 'load' | 'create-demo' | 'create-sheet';
type MessageType = 'info' | 'warning' | 'error';

interface TerminalMessage {
  time: string;
  text: string;
  type: MessageType;
}

interface SyncState {
  isAutoClose: boolean;
  canContinue: boolean;
  forceLoad: boolean;
  hasNonInfoMessage: boolean;
}

interface DataSyncConfig {
  type: SyncType;
  sheetName?: string;
  autoCloseOnError?: boolean;
  autoCloseTimer?: number;
}

@Component({
    selector: 'app-data-sync-modal',
    templateUrl: './data-sync-modal.component.html',
    styleUrls: ['./data-sync-modal.component.scss'],
    standalone: true,
    imports: [NgClass, BaseRectButtonComponent]
})
export class DataSyncModalComponent implements OnInit, OnDestroy {
    public config = inject<DataSyncConfig | SyncType>(MAT_DIALOG_DATA);
    public dialogRef = inject<MatDialogRef<DataSyncModalComponent>>(MatDialogRef);
    private _gigLoggerService = inject(GigWorkflowService);
    private _sheetService = inject(SpreadsheetService);
    private _unsavedDataService = inject(UnsavedDataService);
    private _timerService = inject(TimerService);
    private _logger = inject(LoggerService);

    @ViewChild('terminal', { static: false }) public terminalElement!: ElementRef;
    
    // Configuration inputs
    public type: SyncType;
    private sheetName?: string;
    private autoCloseOnError: boolean;
    private timerDelay: number;
    
    // Timer related properties
    private timerSubscription: Subscription | null = null;
    public currentTime = signal(0);
    public time = 0;
    public currentTimeString = "";

    // Close countdown. Null whenever no countdown is running, which is also what
    // hides the "Keep Open" button.
    private countdownSubscription: Subscription | null = null;
    private countdownResolve: (() => void) | null = null;
    public countdownSeconds = signal<number | null>(null);

    // What the Close button reports to the opener. A countdown only ever starts for a run
    // that was about to close with `true`, so keeping the modal open must not turn that
    // into `false` - the opener skips its reload and "saved" message on `false`.
    private closeResult = false;

    // Sync state management
    protected syncState = signal<SyncState>({
        isAutoClose: true,
        canContinue: false,
        forceLoad: false,
        hasNonInfoMessage: false
    });

    // Terminal messages
    public terminalMessages = signal<TerminalMessage[]>([]);
    
    // Data management
    protected data: ISheet | null = null;
    protected defaultSheet!: ISpreadsheet;

    public get syncStatusLabel(): string {
        if (this.type === 'save') return 'saved';
        if (this.type === 'load') return 'loaded';
        return 'created and loaded';
    }

    /**
     * A run that reported a warning gets a longer countdown than a clean one, since
     * the whole point of the extra time is to read the message before it disappears.
     */
    private get closeDelayMs(): number {
        return this.syncState().hasNonInfoMessage ? SYNC_CLOSE.WARNING_DELAY_MS : this.timerDelay;
    }
    
    constructor() {
        const config = this.config;
 
        // Support both old string format and new config object format
        if (typeof config === 'string') {
            this.type = config;
            this.autoCloseOnError = false;
            this.timerDelay = SYNC_CLOSE.DEFAULT_DELAY_MS;
        } else {
            this.type = config.type;
            this.sheetName = config.sheetName;
            this.autoCloseOnError = config.autoCloseOnError ?? false;
            this.timerDelay = config.autoCloseTimer ?? SYNC_CLOSE.DEFAULT_DELAY_MS;
        }
    }

    public async ngOnInit(): Promise<void> {
        switch (this.type) {
            case 'save':
                this.defaultSheet = await this._sheetService.getDefaultSheet();
                await this.warmup(0);
                await this.saveData();
                break;
            case 'load':
                this.defaultSheet = await this._sheetService.getDefaultSheet();
                await this.warmup(0);
                await this.getData();
                break;
            case 'create-demo':
                await this.createDemoAndLoad();
                break;
            case 'create-sheet':
                await this.createSheetAndLoad();
                break;
            default:
                this.appendToTerminal(`Invalid type: ${this.type}`, 'error');
                break;
        }
        
        await this.completeSync();
    }

    public async warmup(startFrom = 0) {
        this.startTimer(startFrom);
        this.appendToTerminal("Checking service status...");
        
        const response = await this._sheetService.warmUpLambda();
        if (!response) {
            this.processFailure("OFFLINE");
            return;
        }

        this.appendToLastMessage(`ONLINE (${this.currentTime() - this.time}s)`);
        this.time = this.currentTime();
    }

    public async saveData() {
        const sheetData = {} as ISheetSavePayload;
        sheetData.properties = {id: this.defaultSheet.id, name: ""};
        
        // Collect unsaved items once — reused for shift calculation, payload, and synced-ID tracking.
        const { unsavedTrips, unsavedShifts, unsavedExpenses } = await this._unsavedDataService.collectUnsavedItems();

        // Pre-calculate totals for unsaved shifts before saving
        if (unsavedShifts.length > 0) {
            try {
                await this._gigLoggerService.calculateShiftTotals(unsavedShifts);
            } catch {
                this.appendToTerminal('Pre-save shift calculation failed; proceeding with save', 'warning');
            }
        }

        // Capture the save boundary after local shift recalculation so those
        // mutations are included in this save cycle instead of being treated
        // as later edits that should remain unsaved.
        const saveStartedAt = Date.now();

        // Apply serialization to convert 0 → null for input fields (wire-format)
        sheetData.sheets = {
            shifts: SheetSerializerHelper.serializeShifts(unsavedShifts),
            trips: SheetSerializerHelper.serializeTrips(unsavedTrips),
            expenses: unsavedExpenses
        };

        const syncedShiftIds = new Set(unsavedShifts.filter(shift => shift.id !== undefined).map(shift => shift.id!));
        const syncedTripIds = new Set(unsavedTrips.filter(trip => trip.id !== undefined).map(trip => trip.id!));
        const syncedExpenseIds = new Set(unsavedExpenses.filter(expense => expense.id !== undefined).map(expense => expense.id!));

        this.appendToTerminal("Saving changes...");
        const messages = await this._gigLoggerService.saveSheetData(sheetData);
        
        // Process the response using the helper
        const result = ApiMessageHelper.processSheetSaveResponse(messages);
        
        // Display only SAVE_DATA messages
        result.filteredMessages.forEach((msg: ApiMessage) => {
            const messageLevel = msg.level === 'ERROR' ? 'error' : 
                               msg.level === 'WARNING' ? 'warning' : 'info';
            this.appendToTerminal(msg.message, messageLevel);
        });
        
        // Check if save failed
        if (!result.success) {
            this.processFailure("ERROR");
            return;
        }

        // Mark all items as saved in local database after successful save
        await this._unsavedDataService.commitSavedItems(saveStartedAt, syncedTripIds, syncedShiftIds, syncedExpenseIds);

        this.appendToLastMessage(`SAVED (${this.currentTime() - this.time}s)`);
    }

    private async createDemoAndLoad() {
        this.startTimer(0);

        const timestamp = new Date().toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
        });
        const sheetProperties: ISheetProperties = {
            id: '',
            name: `${SHEET_CONSTANTS.DEMO_NAME_PREFIX} - ${timestamp}`
        };

        try {
            this.appendToTerminal('Creating demo spreadsheet file...');
            const linked = await this.createFileAndLink(sheetProperties);
            if (!linked) return;

            // Insert demo data (exclusive to demo flow)
            this.time = this.currentTime();
            this.appendToTerminal('Inserting demo data...');
            await this._gigLoggerService.insertDemoData(linked.id);
            this.appendToLastMessage(`DONE (${this.currentTime() - this.time}s)`);

            await this.warmup(this.currentTime());
            await this.getData();
        } catch (error) {
            this._logger.error('Failed to create and load demo spreadsheet.', error);
            await this.processFailure('ERROR');
        }
    }

    private async createSheetAndLoad() {
        this.startTimer(0);

        const sheetProperties: ISheetProperties = {
            id: '',
            name: this.sheetName?.trim() || 'New Sheet'
        };

        try {
            this.appendToTerminal('Creating spreadsheet file...');
            const linked = await this.createFileAndLink(sheetProperties);
            if (!linked) return;

            await this.warmup(this.currentTime());
            await this.getData();
        } catch (error) {
            this._logger.error('Failed to create and load spreadsheet.', error);
            await this.processFailure('ERROR');
        }
    }

    /**
     * Creates a Google Drive file, unsets any existing default sheets, and links
     * the newly created spreadsheet as the default in local DB.
     * @param sheetProperties Name and placeholder ID for the new spreadsheet.
     * @returns The linked ISpreadsheet, or null if file creation failed.
     */
    private async createFileAndLink(sheetProperties: ISheetProperties): Promise<ISpreadsheet | null> {
        const createdFile = await this._gigLoggerService.createFile(sheetProperties);
        if (!createdFile?.id) {
            await this.processFailure('ERROR');
            return null;
        }
        this.appendToLastMessage(`CREATED (${this.currentTime() - this.time}s)`);

        this.time = this.currentTime();
        this.appendToTerminal('Linking spreadsheet locally...');
        const existingSheets = await this._sheetService.getSpreadsheets();
        for (const existingSheet of existingSheets) {
            if (existingSheet.default === 'true') {
                existingSheet.default = 'false';
                await this._sheetService.update(existingSheet);
            }
        }

        const created: ISpreadsheet = {
            id: createdFile.id,
            name: createdFile.name || sheetProperties.name,
            default: 'true',
            size: 0
        };
        await this._sheetService.add(created);
        this.defaultSheet = created;
        this.appendToLastMessage(`LINKED (${this.currentTime() - this.time}s)`);

        this.time = this.currentTime();
        this.appendToTerminal('Creating sheets...');
        await this._gigLoggerService.createSheet(createdFile.id);
        this.appendToLastMessage(`DONE (${this.currentTime() - this.time}s)`);

        return created;
    }

    private async getData() {
        this.appendToTerminal("Getting sheet data...");
        const data = await this._sheetService.getSpreadsheetData(this.defaultSheet);

        if (!data) {
            this.processFailure("ERROR");
            return;
        }
        this.appendToLastMessage(`DONE (${this.currentTime() - this.time}s)`);

        data.messages.forEach(message => {
            this.appendToTerminal(message.message, message.level.toLowerCase() as MessageType);
        });

        // A load that threw has already been reported as a failure; appending the secondary
        // sheets on top of it would print progress after the error and mix data into a
        // store the primary sheet never reached.
        if (!(await this.loadData(data))) {
            return;
        }

        const secondarySpreadsheets = (await this._sheetService.getSpreadsheets())
            .filter(x => x.default !== "true");
        
        for (const secondarySpreadsheet of secondarySpreadsheets) {
            this.time = this.currentTime();
            this.appendToTerminal("Appending sheet data...");
            const data = await this._sheetService.getSpreadsheetData(secondarySpreadsheet);
            
            if (!data) {
                this.processFailure("ERROR");
                return;
            }
            
            await this._sheetService.appendSpreadsheetData(data);
            this.appendToLastMessage(`APPENDED (${this.currentTime() - this.time}s)`);
        }
    }

    /** Resolves false only when the load itself threw; every other path resolves true. */
    private async loadData(data: ISheet): Promise<boolean> {
        this.time = this.currentTime();
        this.appendToTerminal("Loading sheet data...");

        if (!this.syncState().forceLoad && 
            data.messages.filter(x => x.level.toLowerCase() === 'error').length > 0) {
            this.syncState.update(s => ({ ...s, canContinue: true }));
            this.data = data;
            this.processFailure("ERROR");
            return true;
        }

        // Subscribe to logger messages during load
        const logSubscription = this._logger.onLog.subscribe((msg: { level: string; message: string }) => {
            const messageLevel: MessageType = msg.level === 'error' ? 'error' : msg.level === 'warn' ? 'warning' : 'info';
            this.appendToTerminal(msg.message, messageLevel);
        });

        try {
            await this._sheetService.loadSpreadsheetData(data);
        } catch {
            logSubscription.unsubscribe();
            this.processFailure('ERROR');
            return false;
        }

        // Unsubscribe after load completes
        logSubscription.unsubscribe();

        this.appendToLastMessage(`LOADED (${this.currentTime() - this.time}s)`);
        return true;
    }

    private appendToTerminal(text: string, type: MessageType = 'info') {
        // Tracked here rather than at each call site so every path - load, save, append -
        // earns the longer close countdown when something worth reading is reported.
        if (type !== 'info') {
            this.syncState.update(s => ({ ...s, hasNonInfoMessage: true }));
        }

        this.terminalMessages.update(msgs => [
            ...msgs,
            { time: DateHelper.getMinutesAndSeconds(this.currentTime()), text, type }
        ]);
        this.scrollToBottom();
    }

    private appendToLastMessage(text: string) {
        this.terminalMessages.update(msgs => {
            if (msgs.length === 0) return msgs;
            const updated = [...msgs];
            updated[updated.length - 1] = { ...updated[updated.length - 1], text: updated[updated.length - 1].text + ` ${text}` };
            return updated;
        });
    }

    private updateLastMessageType(type: MessageType) {
        if (type !== 'info') {
            this.syncState.update(s => ({ ...s, hasNonInfoMessage: true }));
        }

        this.terminalMessages.update(msgs => {
            if (msgs.length === 0) return msgs;
            const updated = [...msgs];
            updated[updated.length - 1] = { ...updated[updated.length - 1], type };
            return updated;
        });
    }

    private updateLastMessageTime() {
        this.terminalMessages.update(msgs => {
            if (msgs.length === 0) return msgs;
            const updated = [...msgs];
            updated[updated.length - 1] = { ...updated[updated.length - 1], time: DateHelper.getMinutesAndSeconds(this.currentTime()) };
            return updated;
        });
    }

    private async processFailure(message: string) {
        this.appendToLastMessage(`${message} (${this.currentTime() - this.time}s)`);
        this.updateLastMessageType('error');
        
        // Check if we should auto-close even on error
        if (this.autoCloseOnError) {
            this.syncState.update(s => ({ ...s, isAutoClose: true }));
            this.appendToTerminal(`Error detected - Modal will auto-close in ${this.closeDelayMs / SYNC_CLOSE.TICK_MS}s`);
        } else {
            this.syncState.update(s => ({ ...s, isAutoClose: false }));
            
            if (this.syncState().canContinue) {              
                this.appendToTerminal("Partial data retrieved - Choose an option:", 'warning');
                this.appendToTerminal("• Continue with partial data", 'info');
                this.appendToTerminal("• Retry download", 'info');
                this.appendToTerminal("• Close", 'info');
                this.stopTimer();
            } else {
                this.appendToTerminal('Auto-close disabled');
                this.stopTimer();
            }
        }
    }

    public cancelSync() {
        this.dialogRef.close(this.closeResult);
    }

    public async continueLoad() {
        if (!this.data) {
            this.appendToTerminal("No data to continue with", 'error');
            return;
        }

        this.closeResult = false; // A new run earns its own result.
        this.syncState.update(s => ({ ...s, forceLoad: true, isAutoClose: true, canContinue: false }));
        this.startTimer(this.currentTime());
        await this.loadData(this.data);
        await this.completeSync();
    }

    public async retryLoad() {
        this.closeResult = false; // A new run earns its own result.
        await this.warmup(this.currentTime());
        await this.getData();
    }

    private async completeSync() {
        if (!this.syncState().isAutoClose) {
            this.stopTimer();
            return;
        }

        await this.runCloseCountdown(this.closeDelayMs);
    }

    /**
     * Counts down to close, one second at a time, so that keepOpen() can interrupt it.
     * The previous implementation awaited a bare setTimeout, which nothing could cancel -
     * the only way to keep the modal open was to never start closing in the first place.
     *
     * Resolves either when the modal closes or when the countdown is cancelled, so the
     * caller is never left awaiting a promise that cannot settle.
     */
    private runCloseCountdown(delayMs: number): Promise<void> {
        const seconds = Math.max(1, Math.round(delayMs / SYNC_CLOSE.TICK_MS));
        this.countdownSeconds.set(seconds);

        return new Promise<void>(resolve => {
            this.countdownResolve = resolve;

            this.countdownSubscription = this._timerService
                .countdown(delayMs, SYNC_CLOSE.TICK_MS)
                .subscribe({
                    next: remaining => this.countdownSeconds.set(remaining),
                    complete: () => {
                        this.stopCountdown();
                        this.dialogRef.close(true);
                    }
                });
        });
    }

    private stopCountdown() {
        this.countdownSubscription?.unsubscribe();
        this.countdownSubscription = null;
        this.countdownSeconds.set(null);

        this.countdownResolve?.();
        this.countdownResolve = null;
    }

    /**
     * Cancels the pending close so the messages stay on screen. Clearing isAutoClose
     * also re-enables the Cancel button, which is disabled during an auto-closing run.
     */
    public keepOpen() {
        this.stopCountdown();
        this.stopTimer();
        this.closeResult = true;
        this.syncState.update(s => ({ ...s, isAutoClose: false }));
        this.appendToTerminal('Auto-close cancelled - close when you are done reviewing');
    }

    private startTimer(startFrom = 0) {
        if (this.timerSubscription) {
            this.timerSubscription.unsubscribe();
            this.timerSubscription = null;
        }

        this.timerSubscription = timer(0, 1000)
            .pipe(
                map((x: number) => x + startFrom)
            )
            .subscribe(t => {
                this.currentTime.set(t);
                this.currentTimeString = DateHelper.getMinutesAndSeconds(t);
                this.updateLastMessageTime();
            });

        this.time = this.currentTime();
    }

    private stopTimer() {
        if (this.timerSubscription) {
            this.timerSubscription.unsubscribe();
            this.timerSubscription = null;
        }
    }

    private scrollToBottom() {
        setTimeout(() => {
            if (this.terminalElement && this.terminalElement.nativeElement) {
                this.terminalElement.nativeElement.scrollTop = this.terminalElement.nativeElement.scrollHeight;
            }
        }, 0);
    }

    public ngOnDestroy(): void {
        // Clean up timer subscriptions to prevent memory leaks
        this.stopTimer();
        this.stopCountdown();
    }
}
