/**
 * Milliseconds of processor time that something needs, in all threads of this process. Unlike the time on a clock, this
 * hardly depends on what else the computer does: a test that fails under load says nothing, and hides what others find.
 */
export function processorTime(work: () => void): number {
  const before = process.cpuUsage();
  work();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}
