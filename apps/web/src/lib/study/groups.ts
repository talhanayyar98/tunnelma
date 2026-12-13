/** Words for group settings on the researchers' pages. */
import type { CollaborationConfig } from '@tunnelma/shared';

/** "Solo", "Pairs", "Groups of 3". */
export function groupLabel(size: number): string {
  if (size <= 1) return 'Solo';
  if (size === 2) return 'Pairs';
  return `Groups of ${String(size)}`;
}

/** What a group condition's students get, in a few words, such as "chat, roles, 1 prompt". */
export function collaborationSummary(config: CollaborationConfig): string {
  const parts = [config.chat ? 'chat' : 'no chat'];
  if (config.roleSwap.on) parts.push(`roles swap every ${String(config.roleSwap.everyMin)} min`);
  const shown = [config.explainBeforeRun.show, config.turnTaking.show].filter(Boolean).length;
  parts.push(shown === 0 ? 'prompts only logged' : `${String(shown)} of 2 prompts shown`);
  return parts.join(', ');
}
