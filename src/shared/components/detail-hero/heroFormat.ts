/** "1h 52m", "48m", or '' when the runtime is unknown. */
export const formatHeroRuntime = (minutes: number | null | undefined): string => {
  if (!minutes || !Number.isFinite(minutes) || minutes <= 0) return '';
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  if (!hours) return `${mins}m`;
  return mins ? `${hours}h ${mins}m` : `${hours}h`;
};
