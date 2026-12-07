import { useId } from "react";

/** Ids for a field's control, hint and error, and the aria-describedby that links them. */
const useFieldIds = (hint?: string, errorText?: string) => {
	const id = useId();
	const hintId = `${id}-hint`;
	const errorId = `${id}-error`;
	const describedBy = [hint && hintId, errorText && errorId].filter(Boolean).join(" ") || undefined;
	return { id, hintId, errorId, describedBy };
};

export default useFieldIds;
