import {
  ApplicationConfig,
  provideBrowserGlobalErrorListeners,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideDesignHost } from '@wuk-design/design-sdk';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideDesignHost({
      // localhost vs 127.0.0.1 both used in local demos — accept either.
      shellOrigin: '*',
    }),
  ],
};
