const MINUS = "−"; // a real minus sign, as wide as a plus

export const integer = (value: number) => value.toLocaleString("en-US");
export const decimal = (value: number, digits = 3) => value.toFixed(digits).replace("-", MINUS);
export const signed = (value: number, digits = 4) => {
  const text = decimal(Math.abs(value), digits);
  return Number(text) === 0 ? text : `${value > 0 ? "+" : MINUS}${text}`; // no sign on a rounded zero
};
export const percent = (value: number, digits = 1) => `${decimal(value * 100, digits)}%`;
export const range = ([low, high]: readonly [number, number], format: (value: number) => string) =>
  `${format(low)} to ${format(high)}`;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
  "November", "December"];
/** "2026-01-31" becomes "31 January 2026". */
export const day = (date: string) => `${Number(date.slice(8, 10))} ${month(date)}`;
/** "2017-03-01" becomes "March 2017", without time zones moving the date. */
export const month = (date: string) => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
