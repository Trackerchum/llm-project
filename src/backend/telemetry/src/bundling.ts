/**
 * The npm packages that tracing instruments by patching them as Node loads them from node_modules (see
 * `startTracing`). Code bundled into a service never goes through that loader, so each service's bundle must leave
 * these packages out and require them at runtime, after telemetry has started.
 */
export const instrumentedPackages = ["express", "mongodb", "redis"];

/** Matches an import of one of the packages or of a path inside it: `redis`, `mongodb/lib/bson`. */
const importOf = (packages: string[]) => `(${packages.join("|")})(/|$)`;

/**
 * The tsup options that keep a service's bundle traceable. Every package is bundled, including the workspace packages
 * that are consumed as TypeScript source, except the instrumented ones. Functions keep their names, which esbuild
 * would otherwise change when two share one, so Express middleware spans are named as in the source.
 */
export const tracedBundleOptions = () => ({
	external: [new RegExp(`^${importOf(instrumentedPackages)}`)],
	noExternal: [new RegExp(`^(?!${importOf(instrumentedPackages)})`)],
	keepNames: true,
});
