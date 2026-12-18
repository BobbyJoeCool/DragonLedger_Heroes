import * as Crypto from "expo-crypto";

/**
 * Returns a random UUID v4. Hermes has no global `crypto`, so always use this
 * instead of `crypto.randomUUID()`.
 */
export function newId(): string {
	return Crypto.randomUUID();
}
