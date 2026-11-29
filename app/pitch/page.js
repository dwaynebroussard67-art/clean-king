import { notFound } from 'next/navigation';
import { legacyPitchName } from '../../lib/brand.mjs';
import PitchClient from './pitch-client';
import { CHAPTERS, PITCH_META, FACTS } from '../../lib/pitch/script.mjs';
import { META_AI_ASSETS } from '../../lib/pitch/meta-ai-assets.mjs';
import durations from './durations.json';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: `The $1,000,000 Question | ${legacyPitchName}`,
  description: `A ten-minute investor pitch for ${legacyPitchName}, narrated by Bubbles.`,
  robots: { index: false, follow: false },
};

export default function PitchPage() {
  if (process.env.NODE_ENV === 'production' && process.env.PITCH_ENABLED !== 'true') {
    notFound();
  }
  // Functions are not serializable across the server/client boundary.
  const { audioChapter, ...meta } = PITCH_META;
  return (
    <PitchClient
      chapters={CHAPTERS}
      meta={meta}
      facts={FACTS}
      durations={durations}
      metaAiAssets={META_AI_ASSETS}
    />
  );
}
