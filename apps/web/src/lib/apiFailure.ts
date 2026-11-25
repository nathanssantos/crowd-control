import { ApiError } from '../api/errors.ts';

const NOT_FOUND = 404;
const NETWORK_RETRIES = 1;

export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === NOT_FOUND;
}

export function retryOnlyWhenTheServiceDidNotAnswer(failures: number, error: unknown): boolean {
  return !(error instanceof ApiError) && failures < NETWORK_RETRIES;
}
