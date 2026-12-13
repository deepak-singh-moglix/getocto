import { Types } from 'mongoose';

/**
 * What the API may return for a response type from @octo/shared: the same shape, except that a
 * string may still be an ObjectId or a Date (JSON turns both into strings on the way out).
 * Annotate a handler or service method with `Promise<Wire<Overview>>` and a missing, renamed or
 * wrongly typed field fails the build, here and in the web app.
 */
export type Wire<T> = T extends string
  ? string extends T
    ? T | Types.ObjectId | Date
    : T
  : T extends number | boolean | null | undefined
    ? T
    : T extends (infer U)[]
      ? Wire<U>[]
      : T extends object
        ? unknown extends T
          ? T
          : { [K in keyof T]: Wire<T[K]> }
        : T;
