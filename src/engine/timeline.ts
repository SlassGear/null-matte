export function uniformDurations(count: number, fps: number): number[] {
  if (!Number.isFinite(fps) || fps < 1 || fps > 120) throw new Error("帧率应在 1–120 FPS 之间。");
  return Array.from({ length: count }, (_, i) =>
    Math.round((i + 1) * 1000 / fps) - Math.round(i * 1000 / fps));
}

export function offsets(durations: number[]): number[] {
  return durations.reduce<number[]>((points, ms) => {
    points.push(points[points.length - 1] + ms);
    return points;
  }, [0]);
}

export function findFrame(points: number[], ms: number): number {
  let low = 0, high = points.length - 2;
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2);
    if (points[mid] <= ms) low = mid;
    else high = mid - 1;
  }
  return low;
}
