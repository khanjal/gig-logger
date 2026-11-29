import type { OnInit} from '@angular/core';
import { Component, signal, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatDividerModule } from '@angular/material/divider';
import { LoggerService } from '@services/logger.service';
import { PermissionService } from '@services/permission.service';
import { BaseCardComponent, BaseRectButtonComponent } from '@components/base';
import { MatIcon } from '@angular/material/icon';

type PermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported' | 'checking';

interface PermissionStatus {
  name: string;
  icon: string;
  state: PermissionState;
  description: string;
  canRequest: boolean;
  canRevoke: boolean;
}

@Component({
  selector: 'app-permissions',
  templateUrl: './permissions.component.html',
  styleUrls: ['./permissions.component.scss'],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [BaseCardComponent, BaseRectButtonComponent, MatIcon, MatDividerModule]
})
export class PermissionsComponent implements OnInit {
  private logger = inject(LoggerService);
  private _permissionService = inject(PermissionService);

  public locationPermission = signal<PermissionStatus>({
    name: 'Location',
    icon: 'location_on',
    state: 'checking',
    description: 'Used to search for nearby places and addresses',
    canRequest: false,
    canRevoke: false
  });

  public microphonePermission = signal<PermissionStatus>({
    name: 'Microphone',
    icon: 'mic',
    state: 'checking',
    description: 'Used for voice input when adding trips',
    canRequest: false,
    canRevoke: false
  });

  public async ngOnInit() {
    this.updateLocationPermissionState(this._permissionService.getLocationState());
    this.updateMicrophonePermissionState(this._permissionService.getMicrophoneState());

    this._permissionService.getLocationState$().subscribe(state => this.updateLocationPermissionState(state));
    this._permissionService.getMicrophoneState$().subscribe(state => this.updateMicrophonePermissionState(state));
  }

  private updateLocationPermissionState(state: PermissionState) {
    this.locationPermission.update(p => ({ ...p, state, canRequest: state === 'prompt', canRevoke: false }));
  }

  private updateMicrophonePermissionState(state: PermissionState) {
    this.microphonePermission.update(p => ({ ...p, state, canRequest: state === 'prompt', canRevoke: false }));
  }

  public async requestLocation() {
    try {
      const state = await this._permissionService.requestLocation();
      this.updateLocationPermissionState(state);
    } catch (error) {
      this.logger.error('Error requesting location:', error);
    }
  }

  public async requestMicrophone() {
    try {
      const state = await this._permissionService.requestMicrophone();
      this.updateMicrophonePermissionState(state);
    } catch (error) {
      this.logger.error('Error requesting microphone:', error);
    }
  }

  public getStateColor(state: PermissionState): string {
    switch (state) {
      case 'granted':
        return 'text-success';
      case 'denied':
        return 'text-error';
      case 'prompt':
        return 'text-warning';
      case 'checking':
        return 'text-tertiary';
      case 'unsupported':
        return 'text-tertiary';
      default:
        return 'text-tertiary';
    }
  }

  public getStateIcon(state: PermissionState): string {
    switch (state) {
      case 'granted':
        return 'check_circle';
      case 'denied':
        return 'cancel';
      case 'prompt':
        return 'help';
      case 'checking':
        return 'hourglass_empty';
      case 'unsupported':
        return 'block';
      default:
        return 'help';
    }
  }

  public getStateText(state: PermissionState): string {
    switch (state) {
      case 'granted':
        return 'Granted';
      case 'denied':
        return 'Denied';
      case 'prompt':
        return 'Not Requested';
      case 'checking':
        return 'Checking...';
      case 'unsupported':
        return 'Not Supported';
      default:
        return 'Unknown';
    }
  }

  public openBrowserSettings() {
    alert('To change permissions:\n\n1. Click the lock icon in your browser\'s address bar\n2. Find the permission you want to change\n3. Select "Allow" or "Block"\n4. Refresh this page');
  }
}
