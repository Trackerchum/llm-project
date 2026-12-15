import z from "zod";
import { inputSchema } from "./inputSchema";

type DateTimeArgs = z.infer<typeof inputSchema>;

export { type DateTimeArgs };
