/**
 * How long home delivery takes, as the shop promises it to customers ("3–5 days"). The admin edits this text in
 * Settings; the app shows it as "Delivery in <text>".
 */
export const DELIVERY_ESTIMATE_KEY = 'shipping.deliveryEstimate';
/** Shown until the admin saves their own (and whenever the saved text is empty). */
export const DEFAULT_DELIVERY_ESTIMATE = '3–5 days';
export const DELIVERY_ESTIMATE_MAX_CHARS = 40;

/** The saved value as safe display text: trimmed, one line, capped; the default when empty or not text. */
export function sanitizeDeliveryEstimate(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_DELIVERY_ESTIMATE;
  const text = raw.replace(/\s+/g, ' ').trim().slice(0, DELIVERY_ESTIMATE_MAX_CHARS).trim();
  return text || DEFAULT_DELIVERY_ESTIMATE;
}

/** "Delivery in 3–5 days". */
export function deliveryEstimateLine(estimate: unknown): string {
  return `Delivery in ${sanitizeDeliveryEstimate(estimate)}`;
}
