/**
 * The name to show for a character. The built-in one is stored as "Default",
 * which says nothing to someone reading "Message Default…"; it is Neurix.
 */
export function characterLabel(character: { id?: string | null; name: string } | null | undefined): string {
	if (!character || character.id === "preset:default") return "Neurix";
	return character.name;
}
