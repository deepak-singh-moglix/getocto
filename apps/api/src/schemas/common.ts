import { Schema } from 'mongoose';

/** Helpers every schema file uses. */
export const ts = { timestamps: true } as const;
/**
 * Reference fields are stored as ObjectIds but records carry them as strings (repositories
 * convert), so the schema types see them as strings.
 */
export const ObjectId = Schema.Types.ObjectId as unknown as StringConstructor;
/** A record id, as the app sees it (a string; repositories convert). */
export type Id = string;
