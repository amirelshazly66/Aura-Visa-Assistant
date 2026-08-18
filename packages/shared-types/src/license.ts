export type LicenseStatus = 'ACTIVE' | 'INACTIVE' | 'ERROR';

export interface LicenseInfo {
  status: LicenseStatus;
  provider: string;
  allowedInstallations: number;
  details?: string;
}

/**
 * Licensing placeholder. Only a development provider exists.
 * Real licensing is out of scope until product reliability is proven.
 */
export interface LicenseProvider {
  initialize(): Promise<LicenseInfo>;
  getStatus(): Promise<LicenseInfo>;
  canUseInstallation(installationId: string): Promise<boolean>;
  allowedInstallations(): Promise<number>;
}