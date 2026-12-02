const normaliseToolCallArguments = (argumentsValue: unknown): Record<string, unknown> => {
	if (argumentsValue && typeof argumentsValue === "object" && !Array.isArray(argumentsValue)) {
		return argumentsValue as Record<string, unknown>;
	}

	if (Array.isArray(argumentsValue)) {
		const firstObject = argumentsValue.find((value) => value && typeof value === "object" && !Array.isArray(value));
		if (firstObject) {
			return firstObject as Record<string, unknown>;
		}
	}

	return {};
};

export { normaliseToolCallArguments };
