import type { FirebaseOptions } from 'firebase/app';

export interface AppEnvironment {
  readonly production: boolean;
  /** Connect Auth and Firestore to the local Firebase emulators. */
  readonly useEmulators: boolean;
  readonly firebase: FirebaseOptions;
  /**
   * reCAPTCHA Enterprise site key for Firebase App Check. Empty leaves App Check off; it is
   * also off with the emulators.
   */
  readonly appCheckSiteKey: string;
}
