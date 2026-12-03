import type { ElectronApi } from '@shared/types/api';

declare global {
  interface Window {
    api: ElectronApi;
  }
}

export {};
