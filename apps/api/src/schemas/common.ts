import { Schema, Types } from 'mongoose';

/** Helpers every schema file uses. */
export const ts = { timestamps: true } as const;
export const ObjectId = Schema.Types.ObjectId;
export type Id = Types.ObjectId;
