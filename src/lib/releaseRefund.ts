export type ReleaseType = 'ordinary' | 'repair'
export type RefundRounding = 'floor' | 'ceil' | 'nearest'

export type ReleaseRefundSettings = {
  release_in_list_percentage: number
  release_in_list_rounding: RefundRounding
  release_in_list_minimum: number
  release_out_list_percentage: number
  release_out_list_rounding: RefundRounding
  release_out_list_minimum: number
}

export function calculateReleaseRefund(
  price: number,
  isOut: boolean,
  settings: ReleaseRefundSettings
): number {
  const percentage = isOut
    ? settings.release_out_list_percentage
    : settings.release_in_list_percentage
  const rounding = isOut
    ? settings.release_out_list_rounding
    : settings.release_in_list_rounding
  const minimum = isOut
    ? settings.release_out_list_minimum
    : settings.release_in_list_minimum
  const amount = price * percentage / 100
  const rounded = rounding === 'floor'
    ? Math.floor(amount)
    : rounding === 'ceil'
      ? Math.ceil(amount)
      : Math.round(amount)
  return Math.max(rounded, minimum)
}

export function areReleaseRefundSettingsValid(
  settings: Partial<ReleaseRefundSettings>
): settings is ReleaseRefundSettings {
  return (['in', 'out'] as const).every((status) => {
    const percentage = settings[`release_${status}_list_percentage`]
    const minimum = settings[`release_${status}_list_minimum`]
    const rounding = settings[`release_${status}_list_rounding`]
    return typeof percentage === 'number' && Number.isInteger(percentage) &&
      percentage >= 0 && percentage <= 100 &&
      typeof minimum === 'number' && Number.isSafeInteger(minimum) && minimum >= 0 &&
      (rounding === 'floor' || rounding === 'ceil' || rounding === 'nearest')
  })
}
