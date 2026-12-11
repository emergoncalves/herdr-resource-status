export function usage(before, now) {
  const delta = before ? now.cpu[0] - before.cpu[0] : 0;
  const idle = before ? now.cpu[1] - before.cpu[1] : 0;
  const machineCPU = delta > 0 ? Math.max(0, Math.min(100, 100 * (1 - idle / delta))) : null;
  const seconds = before && before.space === now.space && before.spaceSample && now.spaceSample
    ? now.time - before.time : 0;
  const prior = new Map(Object.values(before?.groups ?? {}).flat().map(([pid, start, ticks]) => [`${pid}:${start}`, ticks]));
  let bytes = 0, cpu = 0;
  const tabs = Object.entries(now.groups).map(([id, processes]) => {
    let ram = 0, ticks = 0;
    for (const [pid, start, total, rss] of processes) {
      ram += rss;
      const prev = prior.get(`${pid}:${start}`);
      if (prev !== undefined) ticks += Math.max(0, total - prev);
    }
    const percent = seconds > 0 ? 100 * ticks / now.hz / seconds : null;
    bytes += ram;
    cpu += percent ?? 0;
    return { id, ram, cpu: percent };
  });
  return { machineCPU, spaceCPU: seconds > 0 ? cpu : null, spaceRAM: now.spaceSample ? bytes : null, tabs };
}
