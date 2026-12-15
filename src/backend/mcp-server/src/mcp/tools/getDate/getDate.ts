import { createDateTimeTool } from "../dateTime";
import { description } from "./description";

const getDate = createDateTimeTool("getDate", description, { dateStyle: "full" });

export { getDate };
