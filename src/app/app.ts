import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { OfflineBanner } from './layout/offline-banner';
import { UpdateBanner } from './layout/update-banner';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, OfflineBanner, UpdateBanner],
  template: '<router-outlet /><app-offline-banner /><app-update-banner />',
})
export class App {}
