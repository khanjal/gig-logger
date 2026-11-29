// Angular core imports
import { CommonModule } from '@angular/common';
import type { ElementRef, OnDestroy, OnInit, OnChanges} from '@angular/core';
import { Component, EventEmitter, forwardRef, Input, Output, ViewChild, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, NG_VALUE_ACCESSOR, ReactiveFormsModule, Validators } from '@angular/forms';

// Angular Material imports
import { MatAutocompleteModule, MatAutocompleteTrigger } from '@angular/material/autocomplete';
import type { MatOptionSelectionChange } from '@angular/material/core';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

// Application-specific imports - Components
import { BaseFieldButtonComponent } from '@components/base/base-field-button/base-field-button.component';

// Application-specific imports - Directives
import { FocusScrollDirective } from '@directives/focus-scroll/focus-scroll.directive';

// Application-specific imports - Interfaces (type-only)

// Application-specific imports - Services
import { AddressService } from '@services/sheets/address.service';
import { DeliveryService } from '@services/sheets/delivery.service';
import { LocationService } from '@services/sheets/location.service';
import { NameService } from '@services/sheets/name.service';
import { PlaceService } from '@services/sheets/place.service';
import { RegionService } from '@services/sheets/region.service';
import { ServiceService } from '@services/sheets/service.service';
import { TypeService } from '@services/sheets/type.service';
import { ServerGooglePlacesService } from '@services/server-google-places.service';
import { LoggerService } from '@services/logger.service';
import { PermissionService } from '@services/permission.service';
import { MockLocationService } from '@services/mock-location.service';
import { DropdownDataService } from '@services/dropdown-data.service';

// Application-specific imports - Pipes
import { ShortAddressPipe } from '@pipes/short-address.pipe';

// RxJS imports
import type { Observable, Subscription } from 'rxjs';
import { switchMap, debounceTime, distinctUntilChanged } from 'rxjs';
import { ScrollingModule } from '@angular/cdk/scrolling';
import type { DropdownType } from '@interfaces/ui/dropdown-data.interface';

// Type-only interface imports (after runtime/service imports)
import type { IAddress } from '@interfaces/entities/address.interface';
import type { IAutocompleteResult } from '@interfaces/external/google-places.interface';
import type { IName } from '@interfaces/entities/name.interface';
import type { IPlace } from '@interfaces/entities/place.interface';
import type { IRegion } from '@interfaces/entities/region.interface';
import type { ISearchItem } from '@interfaces/search/search-item.interface';
import type { IService } from '@interfaces/entities/service.interface';
import type { IType } from '@interfaces/entities/type.interface';

// Utility imports
import { createSearchItem, isRateLimitError, isGoogleResult, isValidSearchType } from './search-input.utils';

@Component({
  selector: 'app-search-input',
  standalone: true,
  imports: [CommonModule, FocusScrollDirective, MatFormFieldModule, MatIconModule, MatInputModule, MatAutocompleteModule, ReactiveFormsModule, ScrollingModule, MatMenuModule, MatProgressSpinnerModule, ShortAddressPipe, MatDialogModule, BaseFieldButtonComponent],
  templateUrl: './search-input.component.html',
  styleUrl: './search-input.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => SearchInputComponent),
      multi: true
    }
  ]
})

export class SearchInputComponent implements OnDestroy, OnInit, OnChanges {
  public dialog = inject(MatDialog);
  private _addressService = inject(AddressService);
  private _deliveryService = inject(DeliveryService);
  private _locationService = inject(LocationService);
  private _nameService = inject(NameService);
  private _placeService = inject(PlaceService);
  private _regionService = inject(RegionService);
  private _serviceService = inject(ServiceService);
  private _typeService = inject(TypeService);
  private _serverGooglePlacesService = inject(ServerGooglePlacesService);
  private logger = inject(LoggerService);
  private _dropdownDataService = inject(DropdownDataService);
  private _permissionService = inject(PermissionService);
  private _mockLocationService = inject(MockLocationService);

  @Input() public enableBottomPadding = false;
  // #region ViewChild, Inputs, Outputs, Form
  @ViewChild(MatAutocompleteTrigger) public autocompleteTrigger!: MatAutocompleteTrigger;
  @ViewChild('searchInput') public inputElement!: ElementRef;
  @Input() public fieldName = '';
  @Input() public searchType = '';
  @Input() public googleSearch: string | undefined;
  @Input() public isRequired = false;
  @Input() public scrollOffset = 100; // Default offset, can be overridden

  @Output() public auxiliaryData: EventEmitter<string> = new EventEmitter<string>();
  @Output() public valueChanged: EventEmitter<string> = new EventEmitter<string>();

  public searchForm = new FormGroup({
    searchInput: new FormControl('')
  });
  // #endregion

  // #region State & Constants
  public filteredItems: Observable<ISearchItem[]> | undefined;
  public filteredItemsArray = signal<ISearchItem[]>([]);
  public showGoogleMapsIcon = signal(false);
  public hasSelection = signal(false);
  public isGoogleSearching = signal(false);
  public showNoGoogleResults = signal(false);
  private initialValue = '';
  // When true skip the next focus handler after a user selection (prevents refocus on mobile)
  private skipNextFocus = signal(false);
  private readonly MIN_GOOGLE_SEARCH_LENGTH = 2;
  private readonly ITEM_HEIGHT = 48;
  private readonly BLUR_DELAY = 100;
  private readonly DEBOUNCE_TIME = 300;
  private readonly CACHE_SIZE_LIMIT = 50;
  private googlePredictionsCache = new Map<string, ISearchItem[]>();
  private searchSubscription?: Subscription;
  private writeValueRequestId = 0;
  // #endregion

  // #region ControlValueAccessor
  private onChange: (value: string) => void = () => {};
  private onTouched: () => void = () => {};

  public get value(): string {
    return this.searchForm.controls.searchInput.value || '';
  }
  public set value(val: string) {
    const currentValue = this.searchForm.controls.searchInput.value || '';
    if (currentValue !== val) {
      this.searchForm.controls.searchInput.setValue(val, { emitEvent: false });
    }
  }
  public writeValue(value: string): void {
    const normalizedValue = value || '';
    this.searchForm.controls.searchInput.setValue(normalizedValue, { emitEvent: false });
    this.initialValue = normalizedValue;
    void this.syncSelectionStateForExternalValue(normalizedValue);
  }
  public registerOnChange(fn: (value: string) => void): void { this.onChange = fn; }
  public registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  public setDisabledState?(): void {}

  public async ngOnInit(): Promise<void> {
    this.validateSearchType();
    this.updateValidators();
    this.setGoogleSearchType();
    this.setupFilteredItems();
  }

  private validateSearchType(): void {
    if (!isValidSearchType(this.searchType)) {
      this.logger.warn(`Invalid search type: ${this.searchType}`);
    }
  }
  public async ngOnChanges(): Promise<void> {
    this.updateValidators();
    this.setGoogleSearchType();
    this.searchForm.controls.searchInput.updateValueAndValidity();

    // Re-evaluate selection/icon state when search type changes.
    const currentValue = this.searchForm.controls.searchInput.value || '';
    void this.syncSelectionStateForExternalValue(currentValue);
  }
  public ngOnDestroy(): void {
    this.cleanupSubscriptions();
    this.cleanupCache();
  }

  private cleanupSubscriptions(): void {
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
  }

  private cleanupCache(): void {
    this.googlePredictionsCache.clear();
  }
  // #endregion

  // #region Event Handlers
  public onInputChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    if (!target) {
      this.logger.warn('Invalid input target in onInputChange');
      return;
    }
    
    const value = target.value;
    this.setInputValue(value);
    this.valueChanged.emit(value);
    
    // Only reset selection state if value actually changed from initial
    if (value !== this.initialValue) {
      this.hasSelection.set(false);
    }
    this.showNoGoogleResults.set(false);
    
    // Hide icon if input is cleared
    if (!value) {
      this.showGoogleMapsIcon.set(false);
      this.isGoogleSearching.set(false);
    }
  }
  
  public onBlur(): void {
    const trimmedValue = this.value.trim();
    if (this.value !== trimmedValue) {
      this.setInputValue(trimmedValue);
    }
    this.onTouched();
    this.valueChanged.emit(trimmedValue);
  }

  public onClear(): void {
    this.setInputValue('');
    this.resetComponentState();
    this.initialValue = '';
    this.valueChanged.emit('');
  }

  private resetComponentState(): void {
    this.googlePredictionsCache.clear();
    this.showGoogleMapsIcon.set(false);
    this.hasSelection.set(false);
    this.filteredItemsArray.set([]);
    this.isGoogleSearching.set(false);
    this.showNoGoogleResults.set(false);
  }
  
  public async onInputSelect(selectedItem: ISearchItem): Promise<void> {
    let finalAddress = selectedItem.name;

    // Get full address for Google results with place ID
    if (selectedItem?.placeId && this.searchType === 'Address') {
      try {
        const fullAddress = await this._serverGooglePlacesService.getFullAddressWithZip(selectedItem.placeId);
        if (fullAddress) {
          finalAddress = fullAddress;
        }
      } catch (error) {
        this.logger.warn('Error getting full address with zip:', error);
        // Continue with original value
      }
    }

    // Emit auxiliary data for place and name searches
    if ((this.searchType === 'Place' || this.searchType === 'Name') && selectedItem?.address) {
      this.auxiliaryData.emit(selectedItem.address);
    }

    this.setInputValue(finalAddress);
    this.initialValue = finalAddress;
    this.hasSelection.set(true);
    this.valueChanged.emit(finalAddress);

    // Clear suggestions and close dropdown so the selected item doesn't reappear
    this.filteredItemsArray.set([]);
    if (this.autocompleteTrigger && this.autocompleteTrigger.panelOpen) {
      try { this.autocompleteTrigger.closePanel(); } catch { /* ignore */ }
    }

    // Blur input after selection
  // Prevent focus handler from immediately re-opening the dropdown on mobile
  this.skipNextFocus.set(true);
  // Clear the skip flag shortly after to restore normal behavior
  setTimeout(() => { this.skipNextFocus.set(false); }, 350);
  this.blurInputAfterDelay();
  }

  // Handle option selection change (works better on touch devices)
  public onOptionSelection(event: MatOptionSelectionChange, item: ISearchItem): void {
    if (event && event.source && event.isUserInput) {
      // Use microtask to avoid ExpressionChangedAfterItHasBeenCheckedError when closing panel
      Promise.resolve().then(async () => {
        try {
          await this.onInputSelect(item);
        } catch {
          // ignore selection errors
        }
        // Ensure the autocomplete panel is closed after selection (extra guard for mobile)
        if (this.autocompleteTrigger && this.autocompleteTrigger.panelOpen) {
          try { this.autocompleteTrigger.closePanel(); } catch { /* ignore */ }
        }
      });
    }
  }

  private blurInputAfterDelay(): void {
    if (this.inputElement) {
      setTimeout(() => {
        this.inputElement.nativeElement.blur();
      }, this.BLUR_DELAY);
    }
  }

  public onFocus(): void {
    // If we just selected an item, skip this focus to avoid re-opening the dropdown on mobile
    if (this.skipNextFocus()) { this.skipNextFocus.set(false); return; }

    // Don't immediately open dropdown - wait for focus-scroll directive signal
    const value = this.value;
    this._filterItems(value).then(items => {
      this.filteredItemsArray.set(items);
      // Don't auto-open dropdown here - let dropdownReady handler do it
    });
  }

  public onDropdownReady(): void {
    // Called by focus-scroll directive when it's safe to open dropdown
    if (this.autocompleteTrigger && !this.autocompleteTrigger.panelOpen && this.filteredItemsArray().length > 0) {
      // Small additional delay to ensure page scroll has fully settled
      setTimeout(() => {
        if (this.autocompleteTrigger && !this.autocompleteTrigger.panelOpen) {
          this.autocompleteTrigger.openPanel();
        }
      }, 50);
    }
  }
  // #endregion

  // #region Public Methods
  public getViewportHeight(items?: ISearchItem[]): number {
    // If showing spinner or no results message, return fixed height
    if (this.isGoogleSearching() || this.showNoGoogleResults()) {
      return this.ITEM_HEIGHT;
    }
    
    const itemsToUse = items || this.filteredItemsArray();
    if (!itemsToUse || itemsToUse.length === 0) {
      return 0;
    }
    // Show up to 10 items to reduce white space and lag
    return Math.min(itemsToUse.length, 10) * this.getItemSize();
  }
  
  public getItemSize(): number {
    // Always use static item height
    return this.ITEM_HEIGHT;
  }

  public openGoogleMaps(): void {
    const searchQuery = encodeURIComponent(this.value || this.fieldName);
    const baseUrl = 'https://www.google.com/maps/search/';
    window.open(`${baseUrl}${searchQuery}`, '_blank');
  }
  public async triggerGoogleSearch(): Promise<void> {
    if (!this.value || this.value.length < this.MIN_GOOGLE_SEARCH_LENGTH) return;
    if (!this.isGoogleSearchType()) return;
    
    this.isGoogleSearching.set(true);
    this.showNoGoogleResults.set(false);
    
    try {
      const googleResults = await this.getGooglePredictions(this.value);
      this.filteredItemsArray.set(googleResults);
      this.showGoogleMapsIcon.set(googleResults.length === 0);
      this.showNoGoogleResults.set(googleResults.length === 0);
      
      // Open the dropdown if closed
      if (this.autocompleteTrigger && !this.autocompleteTrigger.panelOpen) {
        this.autocompleteTrigger.openPanel();
      }
    } catch (error) {
      this.logger.warn('Error triggering Google search:', error);
      this.showGoogleMapsIcon.set(true);
      this.showNoGoogleResults.set(true);
    } finally {
      this.isGoogleSearching.set(false);
    }
  }
  // #endregion

  // #region Search Filtering
  private async getAllItemsForType(): Promise<ISearchItem[]> {
    switch (this.searchType) {
      case 'Address':
        return (await this._filterAddress('')).map(item => createSearchItem(item, 'address'));
      case 'Name':
        return (await this._filterName('')).map(item => createSearchItem(item, 'name'));
      case 'Place':
        return (await this._filterPlace('')).map(item => createSearchItem(item, 'place'));
      case 'Region':
        return (await this._filterRegion('')).map(item => createSearchItem(item, 'region'));
      case 'Service':
        return (await this._filterService('')).map(item => createSearchItem(item, 'service'));
      case 'Type':
        return (await this._filterType('')).map(item => createSearchItem(item, 'type'));
      default:
        return [];
    }
  }

  private async _filterItems(value: string): Promise<ISearchItem[]> {
    if (!value || value.length === 0) {
      return await this.handleEmptySearch();
    }

    const results = await this.getFilteredResults(value);
    this.updateGoogleMapsIconVisibility(results, value);
    return results;
  }

  private async handleEmptySearch(): Promise<ISearchItem[]> {
    let items = await this.getAllItemsForType();
    
    if (items.length === 0) {
      items = await this.getDropdownFallbackBySearchType('');
    }
    
    this.showGoogleMapsIcon.set(false);
    return items;
  }

  private async getFilteredResults(value: string): Promise<ISearchItem[]> {
    switch (this.searchType) {
      case 'Address': {
        const addressResults = (await this._filterAddress(value)).map(item => createSearchItem(item, 'address'));
        if (addressResults.length === 0 && value && value.length >= this.MIN_GOOGLE_SEARCH_LENGTH) {
          this.showGoogleMapsIcon.set(true);
        } else {
          this.showGoogleMapsIcon.set(false);
        }
        return addressResults;
      }
      case 'Name': {
        const names = await this._filterName(value);
        return await this.mapNamesToSearchItems(names);
      }
      case 'Place': {
        const places = await this._filterPlace(value);
        let placeItems = await this.mapPlacesToSearchItems(places);
        placeItems = await this.appendDropdownMatches(placeItems, 'Place', value);
        if (placeItems.length === 0 && value && value.length >= this.MIN_GOOGLE_SEARCH_LENGTH) {
          this.showGoogleMapsIcon.set(true);
        } else {
          this.showGoogleMapsIcon.set(false);
        }
        return placeItems;
      }
      case 'Region':
        return (await this._filterRegion(value)).map(item => createSearchItem(item, 'region'));
      case 'Service':
        return await this.appendDropdownMatches(
          (await this._filterService(value)).map(item => createSearchItem(item, 'service')),
          'Service',
          value
        );
      case 'Type':
        return await this.appendDropdownMatches(
          (await this._filterType(value)).map(item => createSearchItem(item, 'type')),
          'Type',
          value
        );
      default:
        return [];
    }
  }

  private async appendDropdownMatches(existingItems: ISearchItem[], type: DropdownType, value: string): Promise<ISearchItem[]> {
    const existingKeys = new Set(existingItems.map((item: ISearchItem) => item.name.toLowerCase()));
    const dropdownMatches = await this._dropdownDataService.filterDropdown(type, value);

    const fallbackItems = dropdownMatches
      .filter((name: string) => !existingKeys.has(name.toLowerCase()))
      .map((name: string, idx: number) => ({
        id: idx + 1,
        name,
        saved: false,
        value: name,
        trips: 0
      } as ISearchItem));

    return [...existingItems, ...fallbackItems];
  }

  private async getDropdownFallbackBySearchType(value: string): Promise<ISearchItem[]> {
    switch (this.searchType) {
      case 'Place':
        return this.appendDropdownMatches([], 'Place', value);
      case 'Service':
        return this.appendDropdownMatches([], 'Service', value);
      case 'Type':
        return this.appendDropdownMatches([], 'Type', value);
      default:
        return [];
    }
  }

  private updateGoogleMapsIconVisibility(results: ISearchItem[], value: string): void {
    const shouldShowIcon = this.isGoogleSearchType() && 
                          results.length === 0 && 
                          value.length >= this.MIN_GOOGLE_SEARCH_LENGTH;
    this.showGoogleMapsIcon.set(shouldShowIcon);
  }
  // #endregion

  // #region Setup & Configuration
  private updateValidators(): void {
    const control = this.searchForm.controls.searchInput;
    if (this.isRequired) {
      control.setValidators([Validators.required]);
    } else {
      control.clearValidators();
    }
  }

  private setGoogleSearchType(): void {
    if (this.searchType === 'Address') {
      this.googleSearch = 'address';
    } else if (this.searchType === 'Place') {
      this.googleSearch = 'place';
    }
  }

  private setupFilteredItems(): void {
    if (this.searchSubscription) {
      this.searchSubscription.unsubscribe();
    }
    this.filteredItems = this.searchForm.controls.searchInput.valueChanges.pipe(
      debounceTime(this.DEBOUNCE_TIME),
      distinctUntilChanged(),
      switchMap(async value => {
        const trimmedValue = value?.trim() || '';
        if (trimmedValue && this.showGoogleMapsIcon()) {
          this.showGoogleMapsIcon.set(false);
        }
        // No need to clear address listeners - server-side only now
        return await this._filterItems(trimmedValue);
      })
    );
    this.searchSubscription = this.filteredItems.subscribe(items => {
      this.filteredItemsArray.set(items);
    });
    this.filteredItemsArray.set([]);
  }
  // #endregion

  // #region Private Filter Methods
  private async _filterAddress(value: string): Promise<IAddress[]> {
    return await this._addressService.includes('address', value);
  }
  private async _filterName(value: string): Promise<IName[]> {
    return await this._nameService.includes('name', value);
  }
  private async _filterPlace(value: string): Promise<IPlace[]> {
    return await this._placeService.includes('place', value);
  }
  private async _filterRegion(value: string): Promise<IRegion[]> {
    return await this._regionService.filter('region', value);
  }
  private async _filterService(value: string): Promise<IService[]> {
    return await this._serviceService.filter('service', value);
  }
  private async _filterType(value: string): Promise<IType[]> {
    return await this._typeService.filter('type', value);
  }
  // #endregion

  // #region Private Google Helpers
  private async getGooglePredictions(value: string): Promise<ISearchItem[]> {
    if (!this.googleSearch) {
      return [];
    }

    const cacheKey = `${this.googleSearch}:${value.toLowerCase()}`;
    const cachedResults = this.googlePredictionsCache.get(cacheKey);
    
    if (cachedResults) {
      return cachedResults;
    }

    try {
      const predictions = await this._serverGooglePlacesService.getSmartAutocomplete(
        value,
        this.googleSearch,
        'US'
      );

      const results = this.transformGooglePredictions(predictions);
      this.manageCacheSize();
      this.googlePredictionsCache.set(cacheKey, results);
      
      return results;
    } catch (error: unknown) {
      this.handleGoogleSearchError(error);
      return [];
    }
  }

  private transformGooglePredictions(predictions: IAutocompleteResult[]): ISearchItem[] {
    return predictions.map((prediction: IAutocompleteResult) => ({
      id: undefined,
      name: this.googleSearch === 'address' ? prediction.address : prediction.place,
      saved: false,
      value: this.googleSearch === 'address' ? prediction.address : prediction.place,
      trips: 0,
      placeId: prediction.placeDetails?.placeId,
      address: prediction.address
    }));
  }

  private manageCacheSize(): void {
    if (this.googlePredictionsCache.size >= this.CACHE_SIZE_LIMIT) {
      const firstKey = this.googlePredictionsCache.keys().next().value;
      if (firstKey) {
        this.googlePredictionsCache.delete(firstKey);
      }
    }
  }

  private handleGoogleSearchError(error: unknown): void {
    if (this.isRateLimitError(error) && this.isGoogleSearchType()) {
      this.showGoogleMapsIcon.set(true);
    }
    this.logger.warn('Error getting Google predictions:', error);
  }

  private isRateLimitError(error: unknown): boolean {
    return isRateLimitError(error);
  }
  // #endregion

  // #region Data Transformation
  private setInputValue(val: string): void {
    this.searchForm.controls.searchInput.setValue(val, { emitEvent: false });
    this.onChange(val);
  }

  private async syncSelectionStateForExternalValue(value: string): Promise<void> {
    const requestId = ++this.writeValueRequestId;

    if (!value) {
      this.hasSelection.set(false);
      this.showGoogleMapsIcon.set(false);
      return;
    }

    if (!this.isGoogleSearchType()) {
      this.hasSelection.set(true);
      return;
    }

    const isMatched = await this.hasExistingExactMatch(value);

    // Ignore stale async results from older writeValue/ngOnChanges calls.
    if (requestId !== this.writeValueRequestId) {
      return;
    }

    this.hasSelection.set(isMatched);
    this.showGoogleMapsIcon.set(!isMatched && value.length >= this.MIN_GOOGLE_SEARCH_LENGTH);
  }

  private async hasExistingExactMatch(value: string): Promise<boolean> {
    if (this.searchType === 'Place') {
      return !!(await this._placeService.find('place', value));
    }

    if (this.searchType === 'Address') {
      return !!(await this._addressService.find('address', value));
    }

    return false;
  }

  private async mapPlacesToSearchItems(places: IPlace[]): Promise<ISearchItem[]> {
    const items: ISearchItem[] = [];
    for (const place of places) {
      // Always add a base item without address
      items.push({
        id: place.id,
        name: place.place,
        saved: place.saved,
        value: place.place,
        trips: place.trips
      });

      // Address breakdown now comes from the server-computed Locations sheet (RaptorSheets.Gig)
      const locations = await this._locationService.query('place', place.place);
      if (locations.length > 0) {
        // Sort by lastTrip descending (most recent first)
        const sortedLocations = [...locations].sort((a, b) => {
          const dateA = a.lastTrip ? new Date(a.lastTrip).getTime() : 0;
          const dateB = b.lastTrip ? new Date(b.lastTrip).getTime() : 0;
          return dateB - dateA;
        });
        for (const location of sortedLocations) {
          items.push({
            id: place.id,
            name: place.place,
            saved: place.saved,
            value: place.place,
            trips: location.trips,
            address: location.address
          });
        }
      }
    }
    return items;
  }

  private async mapNamesToSearchItems(names: IName[]): Promise<ISearchItem[]> {
    const items: ISearchItem[] = [];
    for (const name of names) {
      // Always add a base item without address
      items.push({
        id: name.id,
        name: name.name,
        saved: name.saved,
        trips: name.trips,
        value: name.name
      });

      // Address breakdown now comes from the server-computed Deliveries sheet (RaptorSheets.Gig)
      const deliveries = await this._deliveryService.query('name', name.name);
      for (const delivery of deliveries) {
        items.push({
          id: name.id,
          name: name.name,
          saved: name.saved,
          value: name.name,
          trips: delivery.trips,
          address: delivery.address
        });
      }
    }
    return items;
  }
  // #endregion

  // #region Utility Methods
  public isGoogleResult(item: ISearchItem): boolean {
    return isGoogleResult(item);
  }

  public isGoogleSearchType(): boolean {
    return this.searchType === 'Address' || this.searchType === 'Place';
  }

  public isLocationAllowed(): boolean {
    if (this._permissionService.getLocationState() !== 'denied') {
      return true;
    }

    return !!this._mockLocationService.getLocation();
  }
  // #endregion
}
