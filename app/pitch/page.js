import { notFound } from 'next/navigation';
import { previewEnabled } from '../../lib/preview-gate.mjs';
export const dynamic='force-dynamic';
import { legacyPitchName } from '../../lib/brand.mjs';
import PitchClient from './pitch-client';
import { CHAPTERS, PITCH_META, FACTS } from '../../lib/pitch/script.mjs';
import { META_AI_ASSETS } from '../../lib/pitch/meta-ai-assets.mjs';
import durations from './durations.json';

export const metadata = {
  title: `The $1,000,000 Question | ${legacyPitchName}`,
  description: `A ten-minute investor pitch for ${legacyPitchName}, narrated by Bubbles.`,
};

export default function PitchPage() {
  if (!previewEnabled(process.env,'DEMO_WORKSPACE_ENABLED')) notFound();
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
