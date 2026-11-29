const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

require("./scripts/build-private-engine.cjs");
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, "..");
const mobileCompilerStub = path.resolve(
  projectRoot,
  "src/lib/mobile-compiler-unavailable.js"
);

const config = getDefaultConfig(projectRoot);

// Linked SDK modules and their installed workspace dependencies are the only sibling inputs.
config.watchFolders = [path.join(workspaceRoot, "xian-js")];
if(process.env.XIAN_METRO_WORKERS) config.maxWorkers=Number(process.env.XIAN_METRO_WORKERS);
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];
config.resolver.unstable_enableSymlinks = true;

const defaultResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === "@xian-tech/compiler") {
    return {
      type: "sourceFile",
      filePath: mobileCompilerStub,
    };
  }

  if (defaultResolveRequest) {
    return defaultResolveRequest(context, moduleName, platform);
  }

  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
