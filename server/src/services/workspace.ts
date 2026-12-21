import type { Prisma, StageKind } from '@prisma/client';

/** The pipeline every new workspace starts with. Admins can rename, reorder and add stages later. */
export const DEFAULT_STAGES: { name: string; probability: number; kind: StageKind }[] = [
  { name: 'New', probability: 10, kind: 'OPEN' },
  { name: 'Qualified', probability: 25, kind: 'OPEN' },
  { name: 'Proposal', probability: 50, kind: 'OPEN' },
  { name: 'Negotiation', probability: 75, kind: 'OPEN' },
  { name: 'Won', probability: 100, kind: 'WON' },
  { name: 'Lost', probability: 0, kind: 'LOST' },
];

export async function createDefaultStages(tx: Prisma.TransactionClient, workspaceId: string) {
  await tx.stage.createMany({
    data: DEFAULT_STAGES.map((s, position) => ({ ...s, position, workspaceId })),
  });
}
