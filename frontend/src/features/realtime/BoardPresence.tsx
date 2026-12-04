import { WifiOff } from 'lucide-react';

import type { BoardRealtime } from '@/features/realtime/useBoardSocket';
import { AvatarGroup } from '@/shared/ui/Avatar';

const pill =
  'inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-sm font-medium backdrop-blur-sm';

/** Who has the board open (mockup page 3) and a notice while the live connection is lost. */
export function BoardPresence({ status, online }: BoardRealtime) {
  if (status === 'reconnecting') {
    return (
      <span role="status" className={`${pill} bg-amber-500/90 text-white`}>
        <WifiOff className="size-4" aria-hidden="true" />
        Reconnecting…
      </span>
    );
  }
  if (online.length === 0) return null;
  const label = `${online.length} online`;
  return (
    <div role="group" aria-label={`Online now: ${online.map((user) => user.name).join(', ')}`}>
      <span className="flex items-center gap-2">
        <AvatarGroup users={online} max={4} className="hidden sm:flex" />
        <span className={pill} title={online.map((user) => user.name).join(', ')}>
          <span className="size-2 rounded-full bg-emerald-400" aria-hidden="true" />
          {label}
        </span>
      </span>
    </div>
  );
}
