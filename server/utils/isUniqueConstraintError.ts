import { Prisma } from "#shared/generated/client";

/** True when a Prisma write failed because a unique constraint was violated */
export function isUniqueConstraintError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}
