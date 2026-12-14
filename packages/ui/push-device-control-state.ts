/** A saved server preference is active only while this browser still has its subscription. */
export function isPushDeviceEnabled(enabledPreference: boolean, state: string): boolean {
  return enabledPreference && state === "subscribed";
}
