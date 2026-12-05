// Whether onboarding has finished on this phone (Hatch's private storage).
import * as SecureStore from 'expo-secure-store';

const KEY = 'hatch.onboarded.v1';

export function isOnboarded(): boolean {
  try {
    return SecureStore.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setOnboarded(done: boolean): void {
  try {
    if (done) SecureStore.setItem(KEY, '1');
    else void SecureStore.deleteItemAsync(KEY);
  } catch {}
}
