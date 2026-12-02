interface JsonRpcRequest<TParams = Record<string, unknown>> {
	jsonrpc: "2.0";
	id?: string;
	method: string;
	params?: TParams;
}

interface JsonRpcSuccess<TResult> {
	jsonrpc: "2.0";
	id: string | number | null;
	result: TResult;
}

interface JsonRpcError {
	jsonrpc: "2.0";
	id: string | number | null;
	error: {
		code: number;
		message: string;
		data?: unknown;
	};
}

type JsonRpcResponse<TResult> = JsonRpcSuccess<TResult> | JsonRpcError;

type MCPListTool = {
	name: string;
	description?: string;
	inputSchema?: Record<string, unknown>;
};

export { type JsonRpcRequest, type JsonRpcSuccess, type JsonRpcError, type JsonRpcResponse, type MCPListTool };
