const hues = [210, 145, 275, 25, 335, 180, 50, 240];

/** Stable per-user hue so the same person keeps the same colour across views. */
export function userHue(id: string): number {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return hues[Math.abs(hash) % hues.length];
}

export function bookingStyle(userId: string): string {
  const hue = userHue(userId);
  return `border-color: hsl(${hue} 65% 55%); background: color-mix(in srgb, hsl(${hue} 65% 55%) 22%, var(--background));`;
}
