import { Component, Input, inject, ChangeDetectionStrategy } from '@angular/core';
import type { ControlValueAccessor} from '@angular/forms';
import { FormsModule, ReactiveFormsModule, NgControl, FormGroupDirective } from '@angular/forms';
import { MatFormField, MatLabel, MatHint, MatError, MatPrefix, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { MatIcon } from '@angular/material/icon';
import { BaseFieldButtonComponent } from '@components/base/base-field-button/base-field-button.component';
import { firstErrorMessage, controlHasError } from './base-input.helpers';

@Component({
  selector: 'app-base-input',
  standalone: true,
  imports: [FormsModule, ReactiveFormsModule, MatFormField, MatLabel, MatHint, MatError, MatPrefix, MatSuffix, MatInput, MatIcon, BaseFieldButtonComponent],
  templateUrl: './base-input.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './base-input.component.scss'
})
export class BaseInputComponent implements ControlValueAccessor {
  public ngControl = inject(NgControl, { optional: true, self: true });
  private parentForm = inject(FormGroupDirective, { optional: true });


  private _disabled = false;
  @Input() public get disabled(): boolean { return this._disabled; }
  public set disabled(v: boolean) {
    this._disabled = v;
  }

  // --- visual inputs ---
  @Input() public label?: string;
  @Input() public type = 'text';
  @Input() public placeholder = '';
  @Input() public hint?: string;
  @Input() public error?: string;
  @Input() public icon?: string;
  @Input() public iconPosition: 'left' | 'right' = 'right';
  @Input() public required = false;
  @Input() public showClear = true;

  // --- value / touched tracking ---
  private _value: string | number | null = null;
  public get value(): string | number | null { return this._value; }
  public set value(val: string | number | null) { this._value = val; }
  private _touched = false;

  // --- ControlValueAccessor callbacks ---
  public onChange: (value: string | number | null) => void = () => {};
  public onTouched: () => void = () => {};

  /**
   * Reusable form input implementing ControlValueAccessor.
   * Works with template-driven and reactive forms.
   */
  constructor() {
    if (this.ngControl) {
      this.ngControl.valueAccessor = this;
    }
  }

  // --- ControlValueAccessor ---
  public writeValue(value: string | number | null): void { this.value = value; }
  public registerOnChange(fn: (value: string | number | null) => void): void { this.onChange = fn; }
  public registerOnTouched(fn: () => void): void { this.onTouched = fn; }
  public setDisabledState(isDisabled: boolean): void { this.disabled = isDisabled; }

  public onValueChange(newValue: string): void {
    if (this.type === 'number') {
      if (newValue === '') {
        this.value = null;
      } else {
        // Keep the raw input text while typing so caret position is preserved.
        // Parsing on every keypress can rewrite the value (e.g. "12.50" -> 12.5)
        // and cause the cursor to jump.
        this.value = newValue;
      }
    } else {
      this.value = newValue;
    }
    this.onChange(this.value);
  }

  public onBlur(): void {
    if (this.type === 'number') {
      const rawValue = typeof this.value === 'string' ? this.value.trim() : this.value;

      if (rawValue === '') {
        this.value = null;
      } else if (typeof rawValue === 'string') {
        const parsed = parseFloat(rawValue);
        this.value = isNaN(parsed) ? null : parsed;
      }

      this.onChange(this.value);
    }

    this.onTouched();
    if (this.ngControl && this.ngControl.control) {
      this.ngControl.control.markAsTouched();
    }
    this._touched = true;
  }

  public onClear(): void {
    this.value = null;
    this.onChange(this.value);
  }

  public get showClearButton(): boolean {
    return this.showClear && !this.empty && !this.disabled;
  }

  // --- validation helpers / public API ---
  public hasError(errorCode?: string): boolean {
    const control = this.ngControl?.control;
    const submitted = !!this.parentForm?.submitted;
    const touched = !!control?.touched;
    return controlHasError(control, errorCode, this.required, touched || this._touched, submitted, this.empty);
  }

  public getErrorMessage(): string | null {
    return firstErrorMessage(this.ngControl?.control, this.required, !!this._touched, !!this.parentForm?.submitted, this.empty);
  }

  public get isRequired(): boolean {
    if (this.required) return true;
    try {
      const control = this.ngControl?.control;
      if (!control) return false;
      if (control.validator) {
        const errors = control.validator(control);
        return !!(errors && errors['required']);
      }
    } catch {
      // ignore
    }
    return false;
  }

  // --- derived state used by validation helpers ---
  public get empty(): boolean { return this.value === null || this.value === undefined || this.value === ''; }

  public get errorState(): boolean {
    const control = this.ngControl?.control;
    const submitted = !!this.parentForm?.submitted;
    if (control) {
      const invalid = control.invalid;
      const touched = control.touched;
      return !!(invalid && (touched || submitted));
    }
    return !!(this.required && (this._touched || submitted) && this.empty);
  }
}
