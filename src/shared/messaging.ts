import type { MessageType } from './types';

export function isBorderStateMessage(
  msg: unknown
): msg is Extract<MessageType, { type: 'BORDER_STATE' }> {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    'type' in msg &&
    (msg as { type: string }).type === 'BORDER_STATE'
  );
}

export function isStatsMessage(
  msg: unknown
): msg is Extract<MessageType, { type: 'STATS' }> {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    'type' in msg &&
    (msg as { type: string }).type === 'STATS'
  );
}
