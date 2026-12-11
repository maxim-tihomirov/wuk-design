import { Component } from '@angular/core';

@Component({
  imports: [],
  selector: 'demo-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  /** Visible marker for HMR demos — edit this string and save to see live update. */
  protected readonly headline = 'Create MR button works';
  protected readonly subcopy =
    'Served by preview-host via ng serve. Edit apps/demo-app/src/app/app.ts and save to verify HMR.';
}
