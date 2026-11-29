import { CommonModule } from '@angular/common';
import type { OnInit, OnDestroy} from '@angular/core';
import { Component, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { LoggerService } from '@services/logger.service';
import { AppUpdateService } from '@services/app-update.service';
import type { Subscription } from 'rxjs';
import { BaseRectButtonComponent } from '@components/base/base-rect-button/base-rect-button.component';
import type { IAppUpdateStatus } from '@interfaces/sync/app-update-status.interface';
import type { IBeforeInstallPromptEvent } from '@interfaces/external/before-install-prompt-event.interface';

@Component({
  selector: 'app-service-worker-status',
  standalone: true,
  imports: [CommonModule, BaseRectButtonComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './service-worker-status.component.html',
})
export class ServiceWorkerStatusComponent implements OnInit, OnDestroy {
  private appUpdateService = inject(AppUpdateService);
  private logger = inject(LoggerService);

  public serviceWorkerStatus = signal('Checking...');
  public isUpdateAvailable = signal(false);
  public showInstallButton = signal(false);
  public isOnline = signal(navigator.onLine);
  private updateStatusSubscription: Subscription | undefined;
  private deferredPrompt: IBeforeInstallPromptEvent | null = null;
  
  public async ngOnInit(): Promise<void> {
    // Subscribe to app update status
    this.updateStatusSubscription = this.appUpdateService.updateStatus$.subscribe(
      (status: IAppUpdateStatus) => {
        this.isUpdateAvailable.set(status.isUpdateAvailable);
        
        if (status.isEnabled) {
          this.serviceWorkerStatus.set(status.isUpdateAvailable ? 'Update Available' : 'Active');
        } else {
          this.serviceWorkerStatus.set('Not Enabled');
        }
      }
    );

    // Listen for the install prompt
    window.addEventListener('beforeinstallprompt', ((e: IBeforeInstallPromptEvent) => {
      e.preventDefault();
      this.deferredPrompt = e;
      this.showInstallButton.set(true);
      this.logger.info('PWA install prompt available');
    }) as EventListener);

    // Hide button if already installed
    window.addEventListener('appinstalled', () => {
      this.showInstallButton.set(false);
      this.logger.info('PWA installed successfully');
    });

    // Check if the app is offline
    window.addEventListener('offline', () => {
      this.isOnline.set(false);
      this.serviceWorkerStatus.set('Offline');
    });

    window.addEventListener('online', () => {
      this.isOnline.set(true);
      // Restore previous status when coming back online
      const currentStatus = this.appUpdateService.getCurrentStatus();
      if (currentStatus.isEnabled) {
        this.serviceWorkerStatus.set(currentStatus.isUpdateAvailable ? 'Update Available' : 'Active');
      } else {
        this.serviceWorkerStatus.set('Not Enabled');
      }
    });
  }
  public ngOnDestroy(): void {
    // Unsubscribe to prevent memory leaks
    if (this.updateStatusSubscription) {
      this.updateStatusSubscription.unsubscribe();
    }
  }
    // Trigger an update if available
  public async updateApp(): Promise<void> {
    try {
      await this.appUpdateService.activateUpdate();
    } catch (error) {
      this.logger.error('Error updating app', error);
    }
  }

  // Install the PWA if prompt is available
  public async installApp(): Promise<void> {
    if (this.deferredPrompt) {
      this.deferredPrompt.prompt();
      const { outcome } = await this.deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        this.logger.info('PWA installed successfully');
      } else {
        this.logger.info('PWA installation declined');
      }
      this.deferredPrompt = null;
      this.showInstallButton.set(false);
    }
  }

  public async forceCacheUpdate(): Promise<void> {
    // Check for internet connectivity before attempting cache update
    if (!navigator.onLine) {
      this.logger.warn('Cannot force cache update - no internet connectivity');
      // Optionally show a user-friendly message here
      return;
    }

    try {
      this.logger.info('Starting force cache update...');
      await this.appUpdateService.forceCacheUpdate();
      this.logger.info('Force cache update completed successfully');
    } catch (error) {
      this.logger.error('Error during force cache update', error);
    }
  }
}