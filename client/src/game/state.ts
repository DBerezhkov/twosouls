// Общее состояние клиента.
import type { LocId } from '../../../shared/content.ts';
import type { MePriv, PlayerPub, Snapshot, WorldPub } from '../../../shared/types.ts';

export const S = {
  slot: 0,
  worldId: '',
  code: '',
  loc: 'village' as LocId,
  me: null as MePriv | null,
  world: null as WorldPub | null,
  snap: null as Snapshot | null,
  serverOffset: 0, // serverNow - Date.now()
  players(): PlayerPub[] { return this.snap?.players ?? []; },
  mine(): PlayerPub | undefined { return this.snap?.players.find(p => p.slot === this.slot); },
  partner(): PlayerPub | undefined { return this.snap?.players.find(p => p.slot !== this.slot); },
  /** Осталось мс до готовности способности. */
  cd(key: string): number {
    const t = this.me?.cooldowns[key] ?? 0;
    return Math.max(0, t - (Date.now() + this.serverOffset));
  },
};
