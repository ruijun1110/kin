/**
 * Format a date to user's local timezone for logging/display
 */
export function formatDateInTimezone(
  date: Date | string,
  timezone?: string
): string {
  const dateObj = date instanceof Date ? date : new Date(date);
  
  if (timezone) {
    return dateObj.toLocaleString('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  }
  
  // Fallback to UTC if no timezone provided
  return dateObj.toISOString();
}

/**
 * Get a timestamp string in user's timezone for logging
 */
export function getTimestampInTimezone(timezone?: string): string {
  const now = new Date();
  return formatDateInTimezone(now, timezone);
}

/**
 * Format date for console logging with timezone info
 */
export function formatLogDate(date: Date | string, timezone?: string): string {
  const dateObj = date instanceof Date ? date : new Date(date);
  
  if (timezone) {
    const localTime = formatDateInTimezone(dateObj, timezone);
    return `${localTime} (${timezone})`;
  }
  
  return dateObj.toISOString() + ' (UTC)';
}

