/**
 * The clock row's name column text. The domain header line already shows the name, period and frequency,
 * so the clock row keeps the clock icon (and the clock name only where an image has no header line).
 */
import type { Domain } from './model'

/** The clock row shows the clock icon only; the period and frequency live in the domain header line. Only an image without a header line names the clock. */
export function clockRowLabel(domain: Pick<Domain, 'name'>, headerShown: boolean): { name: string | null } {
  return { name: headerShown ? null : domain.name }
}
