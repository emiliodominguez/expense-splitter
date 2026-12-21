import type { GroupDto, MemberDto } from "#contracts/groups";
import type { Translator } from "#locales/translator";

/**
 * What a member of a group is called.
 *
 * @param group - The group.
 * @param id - The member.
 * @returns Their name, or nothing for someone the group no longer has.
 */
export function memberName(group: GroupDto, id: string): string {
	return (
		group.members.find(function isMember(member) {
			return member.id === id;
		})?.name ?? ""
	);
}

/**
 * A member's name where the person looking must tell which one is theirs.
 *
 * @param t - The translator in use.
 * @param group - The group.
 * @param member - The member.
 * @returns The name, marked when it is the person looking.
 */
export function memberLabel(t: Translator, group: GroupDto, member: MemberDto): string {
	return member.id === group.me ? t("people.you-named", { name: member.name }) : member.name;
}

/**
 * The members of a group as the options of a select.
 *
 * @param t - The translator in use.
 * @param group - The group.
 * @returns One option per member, in the group's order.
 */
export function memberOptions(t: Translator, group: GroupDto): readonly { readonly value: string; readonly text: string }[] {
	return group.members.map(function toOption(member) {
		return { value: member.id, text: memberLabel(t, group, member) };
	});
}
