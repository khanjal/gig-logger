import { enableProdMode, importProvidersFrom, APP_INITIALIZER, provideZonelessChangeDetection } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { ServiceWorkerModule } from '@angular/service-worker';
import { provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MAT_SNACK_BAR_DEFAULT_OPTIONS } from '@angular/material/snack-bar';
import { OAuthModule, OAuthStorage } from 'angular-oauth2-oidc';
import { SecureCookieStorageService } from './app/shared/services/secure-cookie-storage.service';
import { AppInitializerService } from './app/shared/services/app-initializer.service';

import { AppComponent } from './app/app.component';
import { AppRoutingModule } from './app/app-routing.module';
import { environment } from './environments/environment';

if (environment.production) {
  enableProdMode();
}

// App initializer factory
export function initializeApp(appInitializer: AppInitializerService) {
  return () => appInitializer.initialize();
}

bootstrapApplication(AppComponent, {
  providers: [
    provideZonelessChangeDetection(),
    importProvidersFrom(
      CommonModule,
      RouterModule,
      AppRoutingModule,
      BrowserAnimationsModule,      
      ServiceWorkerModule.register('ngsw-worker.js', {
        enabled: environment.production,
        registrationStrategy: 'registerWhenStable:30000',
        // Enhanced for "works after refresh" issues
        scope: './'
      }),
      OAuthModule.forRoot()
    ),
    provideHttpClient(withXhr(), withInterceptorsFromDi()),
    provideNativeDateAdapter(),
    { provide: MAT_SNACK_BAR_DEFAULT_OPTIONS, useValue: { duration: 2500 } },
    { provide: OAuthStorage, useClass: SecureCookieStorageService },
    {
      provide: APP_INITIALIZER,
      useFactory: initializeApp,
      deps: [AppInitializerService],
      multi: true
    }
  ]
}).catch(err => {
  console.error('Failed to bootstrap application:', err);
  
  // Show user-friendly error message
  const errorContainer = document.createElement('div');
  errorContainer.innerHTML = `
    <div style="
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      height: 100vh;
      text-align: center;
      padding: 20px;
      font-family: Arial, sans-serif;
    ">
      <h1 style="color: var(--error-500, #ef4444); margin-bottom: 16px;">Application Failed to Load</h1>
      <p style="color: var(--color-text-secondary, #4b5563); margin-bottom: 24px;">
        The application encountered an error during startup. Please try refreshing the page.
      </p>
      <button 
        onclick="window.location.reload()" 
        style="
          background: var(--primary-600, #2563eb);
            color: var(--color-text-inverse, #ffffff);
          border: none;
          padding: 12px 24px;
          border-radius: 4px;
          cursor: pointer;
          font-size: 14px;
        "
      >
        Reload Page
      </button>
    </div>
  `;
  
  // Clear the body and show error
  document.body.innerHTML = '';
  document.body.appendChild(errorContainer);
});
