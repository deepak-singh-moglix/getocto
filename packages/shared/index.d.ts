/**
 * The contract between the API and the web app: the shape of each JSON response.
 * The API checks what it returns against these (apps/api/src/common/wire.ts); the web app reads them.
 * Ids and dates are strings here (that is what JSON carries). Types only: nothing to build.
 * Change a shape here and both sides fail to compile until they agree.
 */
export * from './chat';
export * from './portal';
export * from './admin';
export * from './billing';
