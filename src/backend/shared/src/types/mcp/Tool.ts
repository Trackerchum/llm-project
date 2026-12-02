import { z } from "zod";

type Tool = {
	name: string;
	method: string;
	config: {
		description: string;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each tool has its own schema shape
		inputSchema: z.ZodObject<any, any>;
	};
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TODO type for cb (args depend on inputSchema)
	cb: any;
};

export { type Tool };
