import { DestinationStream } from "pino";

/** A log destination that keeps each record, parsed, for tests to inspect. */
export const captureLogs = (): DestinationStream & { records: Record<string, unknown>[] } => {
	const records: Record<string, unknown>[] = [];
	return {
		records,
		write: (line: string) => {
			records.push(JSON.parse(line));
		},
	};
};
