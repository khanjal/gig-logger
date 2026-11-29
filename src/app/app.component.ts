import type { OnInit, OnDestroy} from '@angular/core';
import { Component, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { HeaderComponent } from './shared/header/header.component';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { BaseRectButtonComponent } from '@components/base/base-rect-button/base-rect-button.component';
import type { Subscription } from 'rxjs';
import { Router, NavigationEnd } from '@angular/router';
import { filter } from 'rxjs/operators';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [HeaderComponent, MatProgressSpinner, BaseRectButtonComponent],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./app.component.scss']
})
export class AppComponent implements OnInit, OnDestroy {
  private router = inject(Router);

  public title = 'raptor-gig';
  public isLoading = signal(true);
  public hasError = signal(false);
  private routerSubscription?: Subscription;

  public ngOnInit(): void {
    // Hide loading state after a shorter timeout
    setTimeout(() => {
      this.isLoading.set(false);
    }, 3000); // Reduced to 3 seconds

    // Listen for navigation events to hide loading
    this.routerSubscription = this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => {
        // Add small delay to ensure smooth transition
        setTimeout(() => {
          this.isLoading.set(false);
        }, 100);
      });

    // Hide loading state immediately if page is already loaded
    if (document.readyState === 'complete') {
      this.isLoading.set(false);
    } else {
      window.addEventListener('load', () => {
        this.isLoading.set(false);
      });
    }
  }

  public ngOnDestroy(): void {
    if (this.routerSubscription) {
      this.routerSubscription.unsubscribe();
    }
  }

  public onHeaderError(): void {
    this.hasError.set(true);
    this.isLoading.set(false);
  }

  private _reloadWindow: () => void = () => window.location.reload();

  // Exposed to tests so we can avoid spying on the non-configurable
  // `window.location.reload` in constrained environments.
  public setReloadFn(fn: () => void): void {
    this._reloadWindow = fn;
  }

  public reload(): void {
    this._reloadWindow();
  }
}
