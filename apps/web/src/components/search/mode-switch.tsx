import type { StayType } from '@hongwang/shared';
import { Segmented } from '@/components/ui/segmented';

const MODES = [
  ['nightly', 'Nightly'],
  ['monthly', 'Monthly'],
] as const;

/** Nightly / Monthly (design E1). */
export function ModeSwitch({ value, onChange, className }: { value: StayType; onChange: (v: StayType) => void; className?: string }) {
  return <Segmented label="Length of stay" value={value} options={MODES} onChange={onChange} className={className} />;
}
