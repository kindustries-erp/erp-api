export interface RequestWithUser {
  user?: { sub?: string };
}

export const actorOf = (req: RequestWithUser): string | null =>
  req.user?.sub ?? null;
