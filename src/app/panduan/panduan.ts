import { Component, inject, signal } from '@angular/core';
import { ProfileService } from '../profile.service';

@Component({
  selector: 'app-panduan',
  styleUrl: './panduan.scss',
  templateUrl: './panduan.html',
})
export class Panduan {
  profile = inject(ProfileService);

  zoom = signal(100);

  zoomIn() {
    this.zoom.update((z) => Math.min(200, z + 25));
  }

  zoomOut() {
    this.zoom.update((z) => Math.max(50, z - 25));
  }

  zoomReset() {
    this.zoom.set(100);
  }
}