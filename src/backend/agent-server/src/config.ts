const required = (name: string): string => {
	const value = process.env[name];
	if (!value || !value.trim()) {
		throw new Error(`Missing required environment variable ${name}.`);
	}
	return value.trim();
};

const getConfig = () => ({
	port: parseInt(required("API_PORT"), 10),
	ollamaBaseUrl: required("OLLAMA_BASE_URL"),
});

type Config = ReturnType<typeof getConfig>;

export { getConfig, type Config };
