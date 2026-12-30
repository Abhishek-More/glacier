import { Info, Times } from '../../components/info';
import { PopoverDescription } from '../../components/ui/popover';

/** From apps/distributor/video-counters.mjs. Also in apps/docs/use/analytics.mdx. */
const VIDEOS = [
  ['First day', 'Every 10 minutes'],
  ['Days 2 and 3', 'Every 30 minutes'],
  ['Up to a week', 'Every 2 hours'],
  ['Up to 90 days', 'Once a day'],
  ['Older', 'Once a week'],
];

const OTHERS = [
  ['Followers', 'Every hour'],
  ['Facebook and Instagram daily numbers', 'Every hour'],
  ['YouTube daily numbers', 'Once a day'],
  ['Audience', 'Once a day'],
];

export function UpdateTimes() {
  return <Info title="How often numbers update" note="Platforms can take longer to report." docs="/use/analytics#why-some-numbers-arrive-late">
    <PopoverDescription>Views, likes and comments depend on the video&apos;s age:</PopoverDescription>
    <Times rows={VIDEOS} />
    <PopoverDescription>Everything else:</PopoverDescription>
    <Times rows={OTHERS} />
  </Info>;
}
