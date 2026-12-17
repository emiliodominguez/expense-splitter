/**
 * typescript-eslint does not support the TypeScript 7 API yet. The project
 * type-checks with TS 7, so the lint toolchain is pinned to the official
 * TS 6 side-by-side package instead of the hoisted `typescript` peer.
 * Remove once typescript-eslint ships TS 7 support.
 */
const TS6 = "npm:@typescript/typescript6@^6.0.2";

const LINT_PACKAGES = new Set([
    "typescript-eslint",
    "eslint-config-next",
    "ts-api-utils",
]);

/**
 * Whether a package belongs to the typescript-eslint toolchain.
 * @param {string} name - Package name.
 * @returns {boolean} True when its `typescript` import must resolve to TS 6.
 */
function isLintPackage(name) {
    return LINT_PACKAGES.has(name) || name.startsWith("@typescript-eslint/");
}

/**
 * Rewrites the `typescript` peer of lint packages into a TS 6 dependency.
 * @param {Record<string, any>} pkg - Package manifest.
 * @returns {Record<string, any>} The adjusted manifest.
 */
function readPackage(pkg) {
    if (!isLintPackage(pkg.name)) return pkg;

    const declaresTypescript = Boolean(pkg.peerDependencies?.typescript || pkg.dependencies?.typescript);

    if (!declaresTypescript) return pkg;

    if (pkg.peerDependencies) delete pkg.peerDependencies.typescript;
    if (pkg.peerDependenciesMeta) delete pkg.peerDependenciesMeta.typescript;

    pkg.dependencies = { ...pkg.dependencies, typescript: TS6 };

    return pkg;
}

module.exports = { hooks: { readPackage } };
