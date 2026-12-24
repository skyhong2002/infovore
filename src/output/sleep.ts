import { sleepAxis, sleepHour } from '../health/sleep.js';
import type { HealthConnectExtra, SleepSession, SleepStage } from '../health/types.js';
import { html, timeAmount } from './pages.js';
import { dateFormat } from '../data/time.js';

const stages: Array<{ key: SleepStage; label: string }> = [
  { key: 'deep', label: 'Deep' }, { key: 'light', label: 'Light' },
  { key: 'rem', label: 'REM' }, { key: 'awake', label: 'Awake' },
  { key: 'asleep', label: 'Asleep, no stage' }, { key: 'unknown', label: 'Not provided' },
];
const clock = (timestamp: string) => dateFormat('en-GB', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(timestamp));
const calendar = (timestamp: string) => dateFormat('en', {
  timeZone: 'Asia/Taipei', month: 'short', day: 'numeric',
}).format(new Date(timestamp));
const duration = (seconds: number) => {
  const minutes = Math.round(seconds / 60);
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
};
const asleep = (session: SleepSession) => session.stageSeconds.unknown === session.sessionSeconds
  ? 'Unknown' : `${session.stageSeconds.unknown > 0 ? '≥ ' : ''}${duration(session.asleepSeconds)}`;

export function sleepSection(extra: HealthConnectExtra): string {
  const days = extra.sleep?.days ?? [];
  const visible = days.slice(0, 14);
  const latest = days[0];
  const main = latest?.intervals.reduce<SleepSession | undefined>((longest, session) =>
    !longest || session.sessionSeconds > longest.sessionSeconds ? session : longest, undefined);
  if (!latest || !main) return `<section id="sleep"><div class="platform-section-heading"><h2>Sleep</h2></div>
    <div class="empty-state"><strong>No sleep records received</strong>
    <p>Steps or workouts arriving does not mean sleep has synced. In the Infovore app, tap 「只同步睡眠」 and check the count or the error it reports.</p>
    <p>If it reports 0, check that Health Connect has sleep records, that Garmin Connect may write sleep there, and that Infovore may read it.</p></div></section>`;

  const axis = sleepAxis(visible);
  const position = (hour: number) => (hour - axis.start) / (axis.end - axis.start) * 100;
  const grid = axis.ticks.map((hour) => `<i class="sleep-gridline${hour % 4 === 0 ? ' major' : ''}${hour === 24 ? ' midnight' : ''}" style="left:${position(hour)}%"></i>`).join('');
  const ticks = axis.ticks.filter((hour) => hour % 4 === 0).map((hour) => {
    const h = ((hour % 24) + 24) % 24;
    const suffix = hour < 24 ? 'day before' : hour >= 48 ? 'day after' : '';
    return `<span class="sleep-tick${hour === axis.start ? ' first' : hour === axis.end ? ' last' : ''}${hour % 8 === 0 ? '' : ' minor'}" style="left:${position(hour)}%">${h % 12 || 12}${h < 12 ? 'am' : 'pm'}${suffix ? `<small>${suffix}</small>` : ''}</span>`;
  }).join('');
  const sleeping = main.segments.filter((segment) => !['awake', 'unknown'].includes(segment.stage));
  const onset = sleeping[0]?.startTime;
  const wake = sleeping.at(-1)?.endTime;
  const rows = visible.map((day) => day.intervals.map((session) => {
    const range = `${calendar(session.startTime)} ${clock(session.startTime)} → ${calendar(session.endTime)} ${clock(session.endTime)}`;
    const segments = session.segments.map((segment) => {
      const left = position(sleepHour(day.day, segment.startTime));
      const width = position(sleepHour(day.day, segment.endTime)) - left;
      const label = stages.find((stage) => stage.key === segment.stage)!.label;
      return `<span class="sleep-segment ${segment.stage}" style="left:${left}%;width:${width}%" title="${html(`${label} · ${clock(segment.startTime)}–${clock(segment.endTime)}`)}"></span>`;
    }).join('');
    const breakdown = stages.filter(({ key }) => session.stageSeconds[key] > 0).map(({ key, label }) => `<span><i class="sleep-color ${key}"></i>${label}<strong>${duration(session.stageSeconds[key])}</strong></span>`).join('');
    return `<details class="sleep-row">
      <summary class="sleep-row-summary" aria-label="${html(`${range}, asleep ${asleep(session)}, show stages`)}">
        <span class="sleep-date" title="${html(range)}"><time datetime="${html(day.day)}">${html(calendar(`${day.day}T12:00:00+08:00`))}</time><span class="sleep-hours">${clock(session.startTime)}–${clock(session.endTime)}</span>${day.sessions > 1 && session.sessionSeconds < Math.max(...day.intervals.map((other) => other.sessionSeconds)) ? '<small>nap</small>' : ''}</span>
        <span class="sleep-track" role="img" aria-label="${html(range)}">${grid}${segments}</span>
        <span class="sleep-quality"><strong>${asleep(session)}</strong><span title="Sleep efficiency, not a sleep score">${session.efficiency === null ? '—' : `${session.efficiency}%`}</span><span class="sleep-expand" aria-hidden="true">▸</span></span>
      </summary>
      <div class="sleep-expanded"><p>${html(range)} · recorded ${duration(session.sessionSeconds)} · ${session.efficiency === null ? 'efficiency — · stages incomplete' : `efficiency ${session.efficiency}% · awake ${duration(session.stageSeconds.awake)}`}</p><div class="sleep-breakdown">${breakdown}</div><ol class="sleep-segment-list">${session.segments.map((segment) => `<li>${clock(segment.startTime)}–${clock(segment.endTime)} · ${stages.find((stage) => stage.key === segment.stage)!.label}</li>`).join('')}</ol></div>
    </details>`;
  }).join('')).join('');

  const shownStages = stages.filter(({ key }) => visible.some((day) => day.intervals.some((session) => session.stageSeconds[key] > 0)));
  const legend = shownStages.map(({ key, label }) => `<span><i class="sleep-color ${key}"></i>${label}</span>`).join('');
  const average = days.reduce((sum, day) => sum + day.sessionSeconds, 0) / days.length;
  return `<section id="sleep">
    <div class="platform-section-heading"><h2>Sleep</h2><span>Taipei time, by the day of waking</span></div>
    <p class="sleep-latest-label">Last main sleep, woke ${html(calendar(`${latest.day}T12:00:00+08:00`))}</p>
    <div class="platform-stats sleep-stats">
      <div class="platform-stat"><strong>${asleep(main)}</strong><span>Asleep</span><small>of ${duration(main.sessionSeconds)} recorded</small></div>
      <div class="platform-stat"><strong>${onset ? clock(onset) : '—'}</strong><span>Fell asleep</span><small>recording began ${clock(main.startTime)}</small></div>
      <div class="platform-stat"><strong>${wake ? clock(wake) : '—'}</strong><span>Woke up</span><small>recording ended ${clock(main.endTime)}</small></div>
      <div class="platform-stat"><strong>${main.efficiency === null ? '—' : `${main.efficiency}%`}</strong><span>Efficiency</span><small>${main.efficiency === null ? 'stages incomplete' : `awake ${duration(main.stageSeconds.awake)}`}</small></div>
    </div>
    <div class="sleep-chart-heading"><h3>Last ${visible.length} recorded days</h3><div class="sleep-legend">${legend}</div></div>
    <div class="sleep-timeline">
      <div class="sleep-axis" aria-hidden="true"><span>Woke</span><div>${ticks}</div><span>Asleep</span></div>${rows}
    </div>
    <p class="sleep-history">Select a day for its stages. ${extra.sleep?.totalSessions ?? 0} sleeps received; over the last ${days.length} recorded days the average recording is ${timeAmount(average)} a day, time awake${days.some((day) => day.sessions > 1) ? ' and naps' : ''} included.</p>
    <details class="how"><summary>How sleep is measured</summary><p>The axis runs from 8pm the day before to noon, and extends for naps or late mornings. Falling asleep and waking are the first and last recorded sleep, which can differ from when the recording began and ended.</p><p>Asleep adds up deep, light, REM and unstaged sleep, and leaves out time awake. Where stages are missing or conflict they show as not provided and no efficiency is worked out.</p><p>Efficiency is time asleep divided by the whole recording, from the synced stages only. It is not a sleep score, and 100% does not mean perfect sleep. Health Connect does not provide Garmin's sleep score, so none is shown.</p></details>
  </section>`;
}
