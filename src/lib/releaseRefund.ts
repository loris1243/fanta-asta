export function calculateReleaseRefund(price: number, isOut: boolean): number {
  return isOut ? price : Math.max(Math.floor(price / 2), 1)
}
