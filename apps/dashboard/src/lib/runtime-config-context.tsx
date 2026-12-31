'use client';

import { createContext, useContext, type ReactNode } from 'react';

export interface RuntimeConfigValue {
  readonly landingEnabled: boolean;
}

const RuntimeConfigContext = createContext<RuntimeConfigValue>({
  landingEnabled: false,
});

export function RuntimeConfigProvider({
  landingEnabled,
  children,
}: {
  readonly landingEnabled: boolean;
  readonly children: ReactNode;
}) {
  return (
    <RuntimeConfigContext.Provider value={{ landingEnabled }}>
      {children}
    </RuntimeConfigContext.Provider>
  );
}

export function useRuntimeConfig(): RuntimeConfigValue {
  return useContext(RuntimeConfigContext);
}
