import { Component, EventEmitter, Input, Output, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import type { MatSlideToggleChange } from '@angular/material/slide-toggle';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import type { ThemePreference } from '@interfaces/ui/theme.interface';
import { BaseRectButtonComponent } from '@components/base';

@Component({
  selector: 'app-quick-controls',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatSlideToggleModule, BaseRectButtonComponent],
  templateUrl: './quick-controls.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './quick-controls.component.scss'
})
export class QuickControlsComponent {
  @Input() public hasUnsavedChanges = false;
  @Input() public status: 'idle' | 'syncing' | 'success' | 'error' | 'disabled' = 'idle';
  @Input() public autoSaveEnabled = false;
  @Input() public syncAvailable = true;
  @Input() public themePreference: ThemePreference = 'system';
  @Output() public save = new EventEmitter<void>();
  @Output() public refresh = new EventEmitter<void>();
  @Output() public autoSaveToggle = new EventEmitter<boolean>();
  @Output() public themeChange = new EventEmitter<ThemePreference>();

  private themeCycle: ThemePreference[] = ['light', 'dark', 'system'];

  public onThemeCycle(): void {
    const currentIndex = this.themeCycle.indexOf(this.themePreference);
    const nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % this.themeCycle.length;
    const nextTheme = this.themeCycle[nextIndex];
    this.themeChange.emit(nextTheme);
  }

  public onSaveClick(): void {
    if (this.status === 'syncing') return;
    this.save.emit();
  }

  public onRefreshClick(): void {
    if (this.status === 'syncing') return;
    this.refresh.emit();
  }

  public onAutoSaveToggle(event: MatSlideToggleChange): void {
    this.autoSaveToggle.emit(event.checked);
  }

  public onThemeSelect(theme: ThemePreference, event: MouseEvent): void {
    event.stopPropagation();
    this.themeChange.emit(theme);
  }
}
