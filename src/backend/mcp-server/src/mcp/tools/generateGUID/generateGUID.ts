import { createUUIDTool } from "../generateUUID";
import { description } from "./description";
import { inputSchema } from "./inputSchema";

/** generateUUID under the name GUID, for models that ask for one. */
const generateGUID = createUUIDTool("generateGUID", description, inputSchema);

export { generateGUID };
