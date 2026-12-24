import type { Activity } from '../data/types.js';
import { dateFormat } from '../data/time.js';

export function healthActivityMeta(activity: Activity): string {
  const clock = (value: unknown) => typeof value === 'string' ? dateFormat('en-GB', {
    timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(new Date(value)) : '';
  const span = (seconds: unknown) => {
    const minutes = Math.round(Number(seconds ?? 0) / 60);
    return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  };
  if (activity.status === 'sleep') return [
    `${clock(activity.extra.startTime)}–${clock(activity.extra.endTime)}`,
    activity.extra.asleepSeconds == null ? `${span(activity.extra.sessionSeconds)} recorded, sleep stages not provided`
      : `${activity.extra.partialStages ? '≥ ' : ''}${span(activity.extra.asleepSeconds)} asleep`,
    ...(activity.extra.efficiency == null ? [] : [`${activity.extra.efficiency}% efficiency`]),
    ...(activity.extra.asleepSeconds == null ? [] : [`deep ${span(activity.extra.deepSeconds)} · REM ${span(activity.extra.remSeconds)}`]),
  ].join(' · ');
  if (activity.status === 'workout') return `${activity.extra.durationMinutes ?? 0} min`;
  return 'daily total';
}
