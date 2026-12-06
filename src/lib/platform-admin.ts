function configuredValues(raw: string | null | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((value) => value.trim().toLocaleLowerCase("en-US"))
      .filter(Boolean),
  );
}

/**
 * Platform access is separate from tenant roles. An organisation owner must
 * never gain cross-tenant visibility merely because they own an organisation.
 */
export function isPlatformAdmin(
  user: { id?: string | null; email?: string | null },
  emailsRaw?: string | null,
  userIdsRaw?: string | null,
): boolean {
  const email = user.email?.trim().toLocaleLowerCase("en-US");
  const userId = user.id?.trim().toLocaleLowerCase("en-US");
  const emails = configuredValues(emailsRaw);
  const userIds = configuredValues(userIdsRaw);

  return Boolean(
    (email && emails.has(email)) ||
      (userId && userIds.has(userId)),
  );
}
