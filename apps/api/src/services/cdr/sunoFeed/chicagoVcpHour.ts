/** Do not start 6a or a first-night billing file during the 2am America/Chicago VCP hour. */
export function isChicagoVcpHour(now: Date): boolean {
  const hour = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(now)
  return Number.parseInt(hour, 10) === 2
}
