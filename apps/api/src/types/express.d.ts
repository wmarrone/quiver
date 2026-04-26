import type { User as QuiverUser } from "../entities/User";

/** Passport `deserializeUser` loads our ORM user onto `req.user`. */
declare global {
  namespace Express {
    // Merges with Passport: empty child interface is the standard augmentation pattern.
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface User extends QuiverUser {}
  }
}
export {};
