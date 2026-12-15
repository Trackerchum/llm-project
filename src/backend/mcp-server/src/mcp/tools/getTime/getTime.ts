import { createDateTimeTool } from "../dateTime";
import { description } from "./description";

const getTime = createDateTimeTool("getTime", description, { timeStyle: "long" });

export { getTime };
