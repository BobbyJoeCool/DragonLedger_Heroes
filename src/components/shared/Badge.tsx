/** Small status label. Kept for existing screens; new code uses Chip from components/ui. */

import React from "react";
import { Chip, type ChipVariant } from "../ui/Chip";

interface BadgeProps {
	/** Badge text. */
	label: string;
	/** "debuff" (accent fill, used for conditions), "buff" (success fill) or "neutral" (accent outline). */
	variant?: "buff" | "debuff" | "neutral";
}

const VARIANTS: Record<NonNullable<BadgeProps["variant"]>, ChipVariant> = {
	buff: "success",
	debuff: "filled",
	neutral: "outline",
};

/**
 * Renders a badge as a small chip.
 *
 * @param props - See BadgeProps.
 * @returns The badge.
 */
export function Badge({ label, variant = "neutral" }: BadgeProps) {
	return <Chip label={label} variant={VARIANTS[variant]} />;
}
