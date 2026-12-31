// Monster senses: sight cone for discovery, distance for giving up the chase.
import { angleDiff } from '../core/mathx.js';

export const SENSE = {
  sightRange: 34,   // m — how far the monster can spot the hunter
  halfFov: 1.1,     // rad (~63°) each side of where the monster faces
  hearRange: 6,     // m — noticed regardless of facing when this close
  loseDist: 40,     // m — beyond this the monster starts losing track
  loseTicks: 300,   // 5 s at 60 Hz beyond loseDist → gives up
};

/** True if the monster sees the hunter: in front of it, in range and (with areas) not behind a cliff. */
export function canSee(m, player, dist) {
  if (player.dead) return false;
  if (dist < SENSE.hearRange) return true;
  if (dist > SENSE.sightRange) return false;
  const a = Math.atan2(player.pos.x - m.pos.x, player.pos.z - m.pos.z);
  if (Math.abs(angleDiff(m.yaw, a)) > SENSE.halfFov) return false;
  if (!m.nav?.enabled) return true;
  return dist < 14 || m.world.areaAt(player.pos.x, player.pos.z) === m.area;
}
