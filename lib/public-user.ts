import type { User } from "@/lib/types";

export function toPublicUser(user: User | null) {
  if (!user) {
    return null;
  }
  const { password: _password, ...publicUser } = user;
  return publicUser;
}
