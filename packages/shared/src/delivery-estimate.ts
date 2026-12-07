/**
 * How long home delivery takes, as the shop promises it to customers ("3–5 days"). The admin edits this text in
 * Settings. The app shows it as "Delivery in <text>" unless the text already says "delivery" ("Same Day
 * Delivery" is shown as it is, not as "Delivery in Same Day Delivery").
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

/**
 * The line the app prints:
 *   "3–5 days"          -> "Delivery in 3–5 days"
 *   "Same Day Delivery" -> "Same Day Delivery" (no doubled word)
 */
export function deliveryEstimateLine(estimate: unknown): string {
  const text = sanitizeDeliveryEstimate(estimate);
  if (/delivery/i.test(text)) return text;
  return `Delivery in ${text}`;
}
