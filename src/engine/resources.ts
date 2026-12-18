import type { ClassResourcePool, RestType } from "../types/character";
import type { ResolvedResource } from "./mechanicalEffects";

export function useResource(
	pools: Record<string, ClassResourcePool>,
	resourceKey: string,
	amount: number = 1,
): Record<string, ClassResourcePool> {
	const pool = pools[resourceKey];
	if (!pool || pool.current < amount) return pools;
	return {
		...pools,
		[resourceKey]: { ...pool, current: pool.current - amount },
	};
}

export function canUseResource(
	pools: Record<string, ClassResourcePool>,
	resourceKey: string,
	amount: number = 1,
): boolean {
	const pool = pools[resourceKey];
	return !!pool && pool.current >= amount;
}

export function isDepleted(
	pools: Record<string, ClassResourcePool>,
	resourceKey: string,
): boolean {
	const pool = pools[resourceKey];
	return !pool || pool.current <= 0;
}

export function recoverResources(
	pools: Record<string, ClassResourcePool>,
	resolvedResources: ResolvedResource[],
	restType: RestType,
): Record<string, ClassResourcePool> {
	const result = { ...pools };
	for (const res of resolvedResources) {
		const pool = result[res.resourceKey];
		if (!pool) continue;

		const shouldRecover =
			res.resetOn === "shortRest" ||
			(res.resetOn === "longRest" &&
				(restType === "long" || restType === "full")) ||
			(res.resetOn === "dawn" && restType === "full");

		if (shouldRecover) {
			result[res.resourceKey] = { ...pool, current: pool.max };
		}
	}
	return result;
}

export function initializeResourcePools(
	resolvedResources: ResolvedResource[],
	characterLevel: number,
): Record<string, ClassResourcePool> {
	const pools: Record<string, ClassResourcePool> = {};
	for (const res of resolvedResources) {
		let max: number;
		if (res.scaling && res.scaling.length > 0) {
			const applicable = res.scaling
				.filter((s) => s.level <= characterLevel)
				.sort((a, b) => b.level - a.level);
			max = applicable.length > 0 ? applicable[0].max : 0;
		} else {
			max = parseInt(res.maxFormula, 10) || 0;
		}
		pools[res.resourceKey] = { current: max, max };
	}
	return pools;
}

export function resourcesForRestType(
	resolvedResources: ResolvedResource[],
	restType: RestType,
): ResolvedResource[] {
	return resolvedResources.filter((res) => {
		if (restType === "short") return res.resetOn === "shortRest";
		if (restType === "long")
			return res.resetOn === "shortRest" || res.resetOn === "longRest";
		return res.resetOn !== "never";
	});
}
