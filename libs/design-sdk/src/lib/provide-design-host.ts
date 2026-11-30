import {
  EnvironmentProviders,
  makeEnvironmentProviders,
  provideAppInitializer,
} from '@angular/core';
import { enableDesignHost } from './bridge';
import type { DesignHostOptions } from './types';

/**
 * Angular DI helper — call enableDesignHost during app bootstrap.
 * Use in the pilot app: `providers: [provideDesignHost({ shellOrigin: '...' })]`.
 */
export function provideDesignHost(
  options: DesignHostOptions = {},
): EnvironmentProviders {
  return makeEnvironmentProviders([
    provideAppInitializer(() => {
      enableDesignHost(options);
    }),
  ]);
}
