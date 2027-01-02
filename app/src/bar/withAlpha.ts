/** `#rrggbb` + alpha as `#rrggbbaa` (other colour forms are returned as they are). */
export function withAlpha(hex: string, a: number): string {
  return hex.length === 7 ? hex + Math.round(Math.min(1, Math.max(0, a)) * 255).toString(16).padStart(2, '0') : hex;
}
