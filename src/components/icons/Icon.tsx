import React, { memo } from "react";
import { SvgXml } from "react-native-svg";
import {
	spellSchoolSvgs,
	monsterTypeSvgs,
	classSvgs,
	menuSvgs,
	inventoryTypeSvgs,
} from "./iconData";
import type { IconCategory } from "./types";

const categoryMap: Record<IconCategory, Record<string, string>> = {
	spellSchool: spellSchoolSvgs,
	monsterType: monsterTypeSvgs,
	class: classSvgs,
	menu: menuSvgs,
	inventoryType: inventoryTypeSvgs,
};

interface IconProps {
	category: IconCategory;
	name: string;
	size?: number;
	color?: string;
}

export const Icon = memo(function Icon({
	category,
	name,
	size = 24,
	color,
}: IconProps) {
	const svgMap = categoryMap[category];
	const xml = svgMap[name] ?? svgMap._none;
	if (!xml) return null;
	return <SvgXml xml={xml} width={size} height={size} color={color} />;
});
