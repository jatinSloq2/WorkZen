/**
 * The clock the two-factor code uses. A plain object so a test can replace `now` and move to the
 * next 30-second step without waiting. Everything else keeps using `new Date()`.
 */
export const clock = {
  now: (): number => Date.now(),
};
